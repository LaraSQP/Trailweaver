'use strict';
// Trailweaver app logic
// Data (JSON in localStorage):
//   track     = { id, name, start, area, updated, visible, favorite, favUpdated, pts }   pts = [[lat, lng, unixSeconds], ...]
//   area      = { id, name, updated }
//   tombstone = { t: 'track' | 'area', id, updated }   a deletion waiting to be synced
// "updated" is a millisecond timestamp bumped on every change - sync uses it for last-write-wins
// "favUpdated" only marks an unsent favorite change - it never goes to the server
// This data lives in js/state.js as state.tracks, state.areas, state.settings, state.server and state.tombstones

import { distanceMeters, trackLength } from './js/geo.js';
import { formatKm, formatClock, formatDuration, trackSeconds, shortDate, fullDate, trackLabel } from './js/format.js';
import { computePaths } from './js/paths.js';

import { buildGpx } from './js/gpx.js';
import { download, safeFileName, buildGeoJson, importGpx } from './js/transfer.js';
import { makeDemoTracks } from './js/demo.js';
import { $, toast } from './js/ui.js';
import { state, load, save, remove, PATH_DEFAULTS, CURRENT_KEY, SETTINGS_KEY, AREAS_KEY, TRACKS_KEY } from './js/state.js';
import { tombstone, autoSync, initSync } from './js/sync.js';
import { initUsage, updateUsage } from './js/usage.js';
import { initBlackout, startCountdown, cancelCountdown } from './js/blackout.js';

const HAS_GEO = 'geolocation' in navigator;

// A new walk is named after its area - the date is shown on its own line in the list
const walkName = ( areaId ) =>
{
	const owner = state.areas.find( ( area ) => ( area.id === areaId ) );

	return ( owner !== undefined ) ? owner.name : 'Walk';
};

let activeWalk = null;
let geoWatchId = null;
let wakeLock   = null;
let statsTimer = null;
let lastLines  = [];

const currentArea = () => state.areas.find( ( area ) => ( area.id === state.settings.area ) );
const areaTracks  = () => state.tracks.filter( ( track ) => ( track.area === state.settings.area ) );

const map = L.map( 'map', { zoomControl: false } ).setView( [ 20, 0 ], 2 );

// The tile URL pattern is also matched in sw.js for caching
const topoLayer    = L.tileLayer( 'https://tile.opentopomap.org/{z}/{x}/{y}.png', { maxZoom   : 17, attribution: '© OpenTopoMap, © OpenStreetMap', } );
const streetsLayer = L.tileLayer( 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom : 19, attribution: '© OpenStreetMap', } );

topoLayer.addTo( map );

L.control.layers( { Topographic : topoLayer, Streets: streetsLayer }, null, { position: 'topright' } ).addTo( map );
L.control.zoom( { position      : 'bottomright' } ).addTo( map );

// refresh() clears and redraws rawLayer and pathLayer - liveLine is the line that grows while recording
const rawLayer       = L.layerGroup().addTo( map );
const pathLayer      = L.layerGroup().addTo( map );
const liveLine       = L.polyline( [], { color: '#b3402a', weight: 4 } ).addTo( map );
const positionMarker = L.circleMarker( [ 0, 0 ],
	{
		radius      : 8,
		color       : '#fff',
		weight      : 3,
		fillColor   : '#2a6fb3',
		fillOpacity : 1,
	} );

// Called for every GPS fix. While recording, drops fixes worse than maxacc and
// fixes closer than minStepMeters (3 to 8 m, half the reported accuracy) to the last saved point
function onPosition( position )
{
	const coords = position.coords;

	$( '#sAcc' ).textContent = Math.round( coords.accuracy ) + ' m';

	const latLng = [ coords.latitude, coords.longitude ];

	positionMarker.setLatLng( latLng );

	if( map.hasLayer( positionMarker ) === false )
	{
		positionMarker.addTo( map );
	}

	if( activeWalk === null )
	{
		return;
	}

	if( coords.accuracy > state.settings.maxacc )
	{
		return;
	}

	// First usable fix of a recording: offer to switch or create an area if far from this one
	if( ( activeWalk.pts.length === 0 ) && ( activeWalk.checked !== true ) )
	{
		activeWalk.checked = true;

		checkArea( latLng );
	}

	const lastPoint     = activeWalk.pts[ activeWalk.pts.length - 1 ];
	const minStepMeters = Math.max( 3, Math.min( 8, coords.accuracy / 2 ) );

	if( ( lastPoint !== undefined ) && ( distanceMeters( lastPoint, latLng ) < minStepMeters ) )
	{
		return;
	}

	activeWalk.pts.push( [ +latLng[ 0 ].toFixed( 6 ), +latLng[ 1 ].toFixed( 6 ), Math.round( position.timestamp / 1000 ) ] );
	liveLine.addLatLng( latLng );

	if( ( activeWalk.pts.length === 1 ) || ( activeWalk.pts.length % 3 === 0 ) )
	{
		map.panTo( latLng, { animate: true } );
	}

	// Saved every 5th point so an unfinished walk can be recovered after a crash (see boot)
	if( activeWalk.pts.length % 5 === 0 )
	{
		save( CURRENT_KEY, activeWalk );
	}

	updateStats();
}

function onGeoError( error )
{
	toast( ( error.code === 1 ) ? 'Location permission denied' : 'GPS: ' + error.message );
}

// Browsers pause GPS when the screen turns off, so ask to keep it on
async function keepAwake()
{
	try
	{
		wakeLock = await navigator.wakeLock.request( 'screen' );
	}
	catch
	{
		// Optional feature - ignore failures
	}
}

function updateStats()
{
	if( activeWalk === null )
	{
		return;
	}

	$( '#sDist' ).textContent = formatKm( trackLength( activeWalk.pts ) );
	$( '#sTime' ).textContent = formatClock( Date.now() / 1000 - activeWalk.start );
}

function startRecording()
{
	if( HAS_GEO === false )
	{
		return toast( 'Geolocation not supported' );
	}

	activeWalk =
	{
		id      : Date.now(),
		name    : '',
		start   : Math.round( Date.now() / 1000 ),
		visible : true,
		area    : state.settings.area,
		pts     : [],
	};

	liveLine.setLatLngs( [] );

	geoWatchId = navigator.geolocation.watchPosition( onPosition, onGeoError,
		{
			enableHighAccuracy : true,
			maximumAge         : 0,
			timeout            : 20000,
		} );

	keepAwake();

	statsTimer              = setInterval( updateStats, 1000 );
	$( '#rec' ).textContent = '■ Stop recording';

	$( '#rec' ).classList.add( 'on' );

	$( '#area' ).disabled = true;

	if( state.settings.autoBlack === true )
	{
		startCountdown();
	}
}

function stopRecording()
{
	navigator.geolocation.clearWatch( geoWatchId );

	clearInterval( statsTimer );

	cancelCountdown();

	if( wakeLock !== null )
	{
		wakeLock.release().catch( () => undefined );
		wakeLock = null;
	}

	if( ( activeWalk !== null ) && ( activeWalk.pts.length >= 2 ) )
	{
		activeWalk.updated = Date.now();

		// Looked up here because checkArea may have switched the area after Start
		activeWalk.name = walkName( activeWalk.area );

		// "checked" is a transient recording flag, not part of the saved track
		delete activeWalk.checked;

		state.tracks.push( activeWalk );

		// A full storage keeps the walk in memory only, so say so plainly instead of "Saved"
		if( save( TRACKS_KEY, state.tracks ) === true )
		{
			toast( 'Saved ' + formatKm( trackLength( activeWalk.pts ) ) );
		}
		else
		{
			toast( 'Storage full – walk NOT saved. Export all areas (GPX) before closing the app', 8000 );
		}
	}
	else
	{
		toast( 'Too short – discarded' );
	}

	activeWalk = null;

	remove( CURRENT_KEY );

	liveLine.setLatLngs( [] );

	$( '#rec' ).textContent = '● Start recording';

	$( '#rec' ).classList.remove( 'on' );

	$( '#area' ).disabled     = false;
	$( '#sDist' ).textContent = '0.00 km';
	$( '#sTime' ).textContent = '0:00';

	autoSync();
	refresh();
}

$( '#rec' ).onclick = () =>
{
	if( activeWalk === null )
	{
		startRecording();
	}
	else
	{
		stopRecording();
	}
};

// Returning to the app releases the wake lock, so request it again
function onVisibility()
{
	if( ( document.visibilityState === 'visible' ) && ( activeWalk !== null ) )
	{
		keepAwake();
	}
}

document.addEventListener( 'visibilitychange', onVisibility );

// Centers on the device position. Works without recording, so it asks for a one-time fix
$( '#locate' ).onclick = () =>
{
	if( HAS_GEO === false )
	{
		return toast( 'Geolocation not supported' );
	}

	toast( 'Locating…' );

	navigator.geolocation.getCurrentPosition(
		( position ) =>
		{
			const latLng = [ position.coords.latitude, position.coords.longitude ];

			positionMarker.setLatLng( latLng );

			if( map.hasLayer( positionMarker ) === false )
			{
				positionMarker.addTo( map );
			}

			map.setView( latLng, Math.max( map.getZoom(), 16 ) );
		},
		onGeoError,
		{ enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
	);
};

// The map is resized after the panel changes height, otherwise Leaflet keeps the old size
$( '#toggle' ).onclick = () =>
{
	const hidden = $( '#panel' ).classList.toggle( 'hide' );
	const icon   = $( '#toggleIcon' );
	icon.classList.toggle( 'codicon-menu', hidden );
	icon.classList.toggle( 'codicon-close', ( hidden === false ) );
	setTimeout( () => map.invalidateSize(), 50 );
};

// Pure black layer to save battery on OLED screens - a tap anywhere restores the app
// The theme color is switched too, so the status bar goes black where the browser allows it
// An explanation shows for 10 s, then fades out so the screen is fully black
const themeMeta  = document.querySelector( 'meta[name="theme-color"]' );
const themeColor = themeMeta.content;
let blackTimer   = null;

$( '#blackout' ).onclick = () =>
{
	const status  = ( activeWalk !== null ) ? 'recording your walk' : 'open but not recording';
	const message = $( '#blackMsg' );

	message.textContent = 'Screen blacked out to save battery.\n\nThe phone is still on.\n\nTrailweaver is ' + status + '.\n\nTap anywhere to bring the screen back.';

	message.classList.remove( 'gone' );
	$( '#blackLayer' ).classList.add( 'show' );

	themeMeta.content = '#000000';

	clearTimeout( blackTimer );

	blackTimer = setTimeout( () => message.classList.add( 'gone' ), 10000 );
};

$( '#blackLayer' ).onclick = () =>
{
	clearTimeout( blackTimer );
	$( '#blackLayer' ).classList.remove( 'show' );
	themeMeta.content = themeColor;
};

// Yellow (few passes) to red (many passes)
const rampColor = ( passes, maxPasses ) =>
{
	const ratio = ( maxPasses <= state.settings.minp ) ? 1 : ( passes - state.settings.minp ) / ( maxPasses - state.settings.minp );

	return `hsl(${50 - 50 * ratio},90%,${52 - 8 * ratio}%)`;
};

// Single redraw entry point - call it after any data change
function refresh()
{
	rawLayer.clearLayers();
	pathLayer.clearLayers();

	const visibleTracks = areaTracks().filter( ( track ) => ( track.visible !== false ) );

	if( state.settings.showRaw === true )
	{
		visibleTracks.forEach( ( track ) =>
			L.polyline
				(
					track.pts.map( ( point ) => [ point[ 0 ], point[ 1 ] ] ),
					{ color: '#3a6ea5', weight: 4, opacity: 0.85 }
				).addTo( rawLayer )
		);
	}

	const paths = computePaths( visibleTracks, +state.settings.cell, +state.settings.minp );
	lastLines   = paths.lines;

	for( const line of paths.lines )
	{
		L.polyline( line.points,
			{
				color    : rampColor( line.passes, paths.maxPasses ),
				weight   : 3 + Math.min( 6, line.passes - state.settings.minp ),
				opacity  : 0.95,
				lineCap  : 'round',
				lineJoin : 'round',
			} )
			.bindTooltip( line.passes + ' passes' )
			.addTo( pathLayer );
	}

	$( '#sPaths' ).textContent = ( paths.totalMeters / 1000 ).toFixed( 2 );

	renderAreas();
	renderList();
}

// Outlined star when off, filled when on - always red through the ic-fav color
const setFavoriteIcon = ( button, isOn ) =>
{
	button.firstChild.className = 'codicon codicon-' + ( isOn === true ? 'star-full' : 'star-empty' ) + ' ico ic-fav';

	button.setAttribute( 'aria-pressed', isOn );
};

// Icon-only button. icon is a codicon name, tone picks the color class (ic-<tone> in styles.css)
const iconButton = ( icon, tone, label ) =>
{
	const button = document.createElement( 'button' );
	const glyph  = document.createElement( 'span' );

	glyph.className  = 'codicon codicon-' + icon + ' ico ic-' + tone;
	button.className = 'sm';
	button.title     = label;

	button.setAttribute( 'aria-label', label );
	button.appendChild( glyph );
	return button;
};

// Move dialog: one radio per other area. Tapping an area moves the track at once - Cancel, the
// backdrop or the Android back button closes it without changes
const moveDialog = document.createElement( 'dialog' );

moveDialog.className = 'moveDlg';

moveDialog.onclick = ( event ) =>
{
	if( event.target === moveDialog )
	{
		moveDialog.close();
	}
};

document.body.appendChild( moveDialog );

const moveTrack = ( track, targetArea ) =>
{
	track.area    = targetArea.id;
	track.updated = Date.now();

	autoSync();
	save( TRACKS_KEY, state.tracks );
	refresh();

	toast( 'Moved to ' + targetArea.name );
};

const pickArea = ( track, otherAreas ) =>
{
	const body     = document.createElement( 'div' );
	body.className = 'moveBody';

	const title       = document.createElement( 'p' );
	title.className   = 'moveTitle';
	title.textContent = 'Move "' + trackLabel( track ) + '" to:';

	const list     = document.createElement( 'div' );
	list.className = 'moveList';

	for( const area of otherAreas )
	{
		const row = document.createElement( 'label' );

		row.className = 'moveOpt';

		const radio = document.createElement( 'input' );

		radio.type = 'radio';
		radio.name = 'moveArea';

		const text       = document.createElement( 'span' );
		text.textContent = area.name + ' (' + state.tracks.filter( ( other ) => ( other.area === area.id ) ).length + ')';

		radio.onchange = () =>
		{
			moveDialog.close();

			moveTrack( track, area );
		};

		row.append( radio, text );
		list.appendChild( row );
	}

	const cancel       = document.createElement( 'button' );
	cancel.className   = 'sm moveCancel';
	cancel.textContent = 'Cancel';
	cancel.onclick     = () => moveDialog.close();

	body.append( title, list, cancel );
	moveDialog.replaceChildren( body );
	moveDialog.showModal();
};

// Ids of the tracks whose card is expanded - kept here because renderList() rebuilds every card
const expandedTracks = new Set();

function renderList()
{
	const listElement = $( '#list' );

	if( areaTracks().length === 0 )
	{
		listElement.innerHTML = '<p class="hint">No tracks in this area yet. Press Start, walk, then Stop. Paths appear in yellow→red where several walks overlap.</p>';

		return;
	}

	listElement.innerHTML = '';
	const newestFirst     = areaTracks().slice().reverse();

	for( const track of newestFirst )
	{
		const row     = document.createElement( 'div' );
		row.className = 'track';

		const checkbox   = document.createElement( 'input' );
		checkbox.type    = 'checkbox';
		checkbox.checked = ( track.visible !== false );

		checkbox.setAttribute( 'aria-label', 'Show ' + trackLabel( track ) + ' on map' );

		checkbox.className = 'track-check';

		const info     = document.createElement( 'div' );
		info.className = 'track-info';

		// Header, always visible: short date · distance · time
		const seconds = trackSeconds( track );
		const parts   = [ shortDate( track ), formatKm( trackLength( track.pts ) ), ( seconds > 0 ) ? formatDuration( seconds ) : '' ];

		const headLine     = document.createElement( 'div' );
		headLine.className = 'track-head';
		headLine.textContent = [
			parts[ 0 ],
			parts.slice( 1 ).filter( ( part ) => ( part !== '' ) ).join( ' · ' )
		].filter( ( part ) => ( part !== '' ) ).join( '\n' );

		info.append( headLine );

		// Details, shown when expanded: name, full timestamp · points, then the action buttons
		const details     = document.createElement( 'div' );
		details.className = 'track-details';

		const nameLine       = document.createElement( 'div' );
		nameLine.className   = 'track-name';
		nameLine.textContent = track.name || '';
		nameLine.hidden      = ( nameLine.textContent === '' );

		const stampLine       = document.createElement( 'div' );
		stampLine.className   = 'track-date';
		stampLine.textContent = [ fullDate( track ), track.pts.length + ' pts' ].filter( ( part ) => ( part !== '' ) ).join( ' · ' );

		const actions     = document.createElement( 'div' );
		actions.className = 'track-actions';

		const zoomButton     = iconButton( 'location', 'locate', 'Find track on map' );
		const moveButton     = iconButton( 'move', 'move', 'Move track to another area' );
		const renameButton   = iconButton( 'edit', 'rename', 'Rename track' );
		const deleteButton   = iconButton( 'trash', 'delete', 'Delete track' );
		const favoriteButton = iconButton( 'star-empty', 'fav', 'Favorite' );
		const toggleButton   = iconButton( 'fold-down', 'toggle', 'Show details' );

		toggleButton.classList.add( 'track-toggle' );
		favoriteButton.classList.add( 'track-fav' );

		setFavoriteIcon( favoriteButton, ( track.favorite === true ) );

		actions.append( zoomButton, moveButton, renameButton, deleteButton );
		details.append( nameLine, stampLine, actions );
		row.append( checkbox, info, favoriteButton, toggleButton, details );

		// Collapsed: checkbox, name, short date. Expanded: full date, details and the action buttons
		const setOpen = ( open ) =>
		{
			const label = ( open === true ) ? 'Hide details' : 'Show details';

			row.classList.toggle( 'open', open );

			toggleButton.firstChild.className = 'codicon codicon-fold-' + ( ( open === true ) ? 'up' : 'down' ) + ' ico ic-toggle';
			toggleButton.title                = label;

			toggleButton.setAttribute( 'aria-label', label );
			toggleButton.setAttribute( 'aria-expanded', String( open ) );
		};

		toggleButton.onclick = () =>
		{
			const open = ( row.classList.contains( 'open' ) === false );

			if( open === true )
			{
				expandedTracks.add( track.id );
			}
			else
			{
				expandedTracks.delete( track.id );
			}

			setOpen( open );
		};

		setOpen( expandedTracks.has( track.id ) );

		moveButton.onclick = () =>
		{
			const otherAreas = state.areas.filter( ( area ) => ( area.id !== state.settings.area ) );

			if( otherAreas.length === 0 )
			{
				return toast( 'Create another area first' );
			}

			pickArea( track, otherAreas );
		};

		renameButton.onclick = () =>
		{
			const newName = prompt( 'Rename track:', track.name );

			if( ( newName !== null ) && ( newName.trim() !== '' ) )
			{
				track.name    = newName.trim();
				track.updated = Date.now();

				save( TRACKS_KEY, state.tracks );
				refresh();
				autoSync();
			}
		};

		checkbox.onchange = () =>
		{
			track.visible = checkbox.checked;

			save( TRACKS_KEY, state.tracks );
			refresh();
		};

		favoriteButton.onclick = () =>
		{
			track.favorite   = ( track.favorite !== true );
			track.favUpdated = Date.now();

			setFavoriteIcon( favoriteButton, track.favorite );
			save( TRACKS_KEY, state.tracks );
			autoSync();
		};

		zoomButton.onclick = () => map.fitBounds( L.latLngBounds( track.pts.map( ( point ) => [ point[ 0 ], point[ 1 ] ] ) ), { padding: [ 30, 30 ] } );

		deleteButton.onclick = () =>
		{
			if( confirm( 'Delete this track?' ) === true )
			{
				tombstone( 'track', track.id );

				state.tracks = state.tracks.filter( ( other ) => ( other !== track ) );

				save( TRACKS_KEY, state.tracks );
				refresh();
				autoSync();
			}
		};

		listElement.appendChild( row );
	}
}

// Sets the visible flag of every track in this area - "rule" decides the value per track
const checkTracks = ( rule ) =>
{
	for( const track of areaTracks() )
	{
		track.visible = rule( track );
	}

	save( TRACKS_KEY, state.tracks );
	refresh();
};

$( '#chkAll' ).onclick  = () => checkTracks( () => true );
$( '#chkNone' ).onclick = () => checkTracks( () => false );
$( '#chkFav' ).onclick  = () => checkTracks( ( track ) => ( track.visible !== false ) || ( track.favorite === true ) );

// Data tab footer: the version comes from SHELL in sw.js (the only place to bump it)
// Two versions listed means an update is waiting, ie, a version that differs from the expected one means a stale file
const showVersion = async () =>
{
	let versionText = 'none';
	try
	{
		const cacheNames = ( await caches.keys() ).filter( ( cacheName ) => cacheName.startsWith( 'trailweaver-shell-' ) );
		versionText      = ( cacheNames.length > 0 ) ? cacheNames.map( ( cacheName ) => cacheName.slice( 18 ) ).join( ', ' ) : 'none';
	}
	catch
	{
		versionText = 'unavailable';
	}

	$( '#ver' ).textContent = 'Version: ' + versionText;
};

// Fit the map to the current area, or to the device position if the area has no tracks
function fitAll()
{
	const allPoints = areaTracks().flatMap( ( track ) => track.pts.map( ( point ) => [ point[ 0 ], point[ 1 ] ] ) );

	if( allPoints.length > 0 )
	{
		map.fitBounds( L.latLngBounds( allPoints ), { padding: [ 30, 30 ] } );
	}
	else if( HAS_GEO === true )
	{
		navigator.geolocation.getCurrentPosition
			(
				( position ) => map.setView( [ position.coords.latitude, position.coords.longitude ], 15 ),
				() => undefined,
				{ timeout: 8000 }
			);
	}
}

// The value label follows the slider while dragging - save and redraw only on release
function bindSetting( sliderId, key, labelId, unit )
{
	const slider = $( '#' + sliderId );
	const label  = $( '#' + labelId );

	slider.value      = state.settings[ key ];
	label.textContent = state.settings[ key ] + unit;
	slider.oninput    = () =>
	{
		state.settings[ key ] = +slider.value;
		label.textContent     = slider.value + unit;
	};

	slider.onchange = () =>
	{
		save( SETTINGS_KEY, state.settings );
		refresh();
	};
}

bindSetting( 'cell', 'cell', 'vCell', ' m' );
bindSetting( 'minp', 'minp', 'vMin', '×' );
bindSetting( 'maxacc', 'maxacc', 'vAcc', ' m' );

$( '#pathReset' ).onclick = () =>
{
	Object.assign( state.settings, PATH_DEFAULTS );
	bindSetting( 'cell', 'cell', 'vCell', ' m' );
	bindSetting( 'minp', 'minp', 'vMin', '×' );
	bindSetting( 'maxacc', 'maxacc', 'vAcc', ' m' );
	save( SETTINGS_KEY, state.settings );
	refresh();

	toast( 'Path settings reset' );
};

initBlackout( () => ( activeWalk !== null ) );

$( '#autoBlack' ).checked = ( state.settings.autoBlack === true );
$( '#autoBlack' ).onchange = ( event ) =>
{
	state.settings.autoBlack = event.target.checked;

	save( SETTINGS_KEY, state.settings );
};

$( '#showRaw' ).checked  = state.settings.showRaw;
$( '#showRaw' ).onchange = ( event ) =>
{
	state.settings.showRaw = event.target.checked;

	save( SETTINGS_KEY, state.settings );
	refresh();
};

// Tab button data-t="x" shows the element with id "t-x"
for( const tabButton of document.querySelectorAll( '.tabs button' ) )
{
	tabButton.onclick = () =>
	{
		for( const element of document.querySelectorAll( '.tabs button,.tab' ) )
		{
			element.classList.remove( 'active' );
		}

		tabButton.classList.add( 'active' );

		$( '#t-' + tabButton.dataset.t ).classList.add( 'active' );

		// Other apps on the same site may have changed localStorage since the last save
		if( tabButton.dataset.t === 'data' )
		{
			updateUsage();
		}
	};
}

const exportGpx = ( trackList, fileName ) =>
{
	if( trackList.length === 0 )
	{
		return toast( 'Nothing to export' );
	}

	const areaNameOf = ( areaId ) =>
	{
		const owner = state.areas.find( ( area ) => ( area.id === areaId ) );

		return ( owner !== undefined ) ? owner.name : '';
	};

	download( fileName, buildGpx( trackList, areaNameOf ), 'application/gpx+xml' );
};

const safeName = () => safeFileName( currentArea().name );

$( '#exGpx' ).onclick = () => exportGpx( areaTracks(), 'trailweaver-' + safeName() + '.gpx' );
$( '#exAll' ).onclick = () => exportGpx( state.tracks, 'trailweaver-all-areas.gpx' );

$( '#exGeo' ).onclick = () =>
{
	if( lastLines.length === 0 )
	{
		return toast( 'No paths yet – lower the pass threshold?' );
	}

	download( 'trailweaver-paths-' + safeName() + '.geojson', buildGeoJson( lastLines ), 'application/geo+json' );
};

$( '#imp' ).onclick = () => $( '#file' ).click();

$( '#file' ).onchange = async ( event ) =>
{
	const entries = [];

	for( const file of event.target.files )
	{
		entries.push( { fileName: file.name, text: await file.text() } );
	}

	event.target.value = '';

	const result = importGpx( entries, state.tracks, state.areas, state.settings.area );

	result.areas.forEach( ( area ) => state.areas.push( area ) );
	result.tracks.forEach( ( track ) => state.tracks.push( track ) );

	const saved = ( save( TRACKS_KEY, state.tracks ) === true ) && ( save( AREAS_KEY, state.areas ) === true );

	refresh();
	fitAll();
	autoSync();

	if( saved === false )
	{
		return toast( 'Storage full – imported tracks NOT saved. Delete some tracks, then import again', 8000 );
	}

	toast( result.tracks.length + ' track(s) imported' + ( ( result.skipped > 0 ) ? ', ' + result.skipped + ' duplicate(s) skipped' : '' ) );
};

$( '#wipe' ).onclick = () =>
{
	const where = ( state.server.token !== '' ) ? ', here and on the server' : ' on this device';

	if( confirm( 'Delete ALL tracks in ALL areas' + where + '?' ) === true )
	{
		state.tracks.forEach( ( track ) => tombstone( 'track', track.id ) );
		state.tracks = [];
		save( TRACKS_KEY, state.tracks );
		refresh();
		autoSync();
	}
};

// Adds 7 demo walks around the map center
$( '#demo' ).onclick = () =>
{
	const center = map.getCenter();

	for( const track of makeDemoTracks( [ center.lat, center.lng ], state.settings.area, Date.now() ) )
	{
		state.tracks.push( track );
	}

	const saved = save( TRACKS_KEY, state.tracks );

	refresh();
	fitAll();

	if( saved === true )
	{
		toast( 'Demo walks added – paths emerge where they overlap' );
	}
};

function renderAreas()
{
	const select     = $( '#area' );
	select.innerHTML = '';

	for( const area of state.areas )
	{
		const option       = document.createElement( 'option' );
		option.value       = area.id;
		option.textContent = area.name + ' (' + state.tracks.filter( ( track ) => ( track.area === area.id ) ).length + ')';

		if( area.id === state.settings.area )
		{
			option.selected = true;
		}

		select.appendChild( option );
	}
}

// A recording in progress follows into the new area
function setArea( areaId )
{
	state.settings.area = areaId;
	save( SETTINGS_KEY, state.settings );

	if( activeWalk !== null )
	{
		activeWalk.area = areaId;
	}

	refresh();
	fitAll();
}

function newArea( name )
{
	const area = { id: 'a' + Date.now(), name: name.trim(), updated: Date.now() };

	state.areas.push( area );
	save( AREAS_KEY, state.areas );
	setArea( area.id );
	autoSync();
}

// Distance in meters to the nearest point of the given tracks (checks every 3rd point)
const nearestMeters = ( trackList, latLng ) =>
{
	let best = Infinity;

	for( const track of trackList )
	{
		for( let i = 0; i < track.pts.length; i += 3 )
		{
			const meters = distanceMeters( latLng, track.pts[ i ] );

			if( meters < best )
			{
				best = meters;
			}
		}
	}

	return best;
};

// Runs at the first fix of a recording. More than 3 km from this area's tracks: offer the nearest
// other area within 1.5 km, otherwise offer a new area. Declining keeps the current area
function checkArea( latLng )
{
	const ownTracks = areaTracks();

	if( ( ownTracks.length === 0 ) || ( nearestMeters( ownTracks, latLng ) < 3000 ) )
	{
		return;
	}

	const otherAreas = state.areas.filter( ( area ) => ( area.id !== state.settings.area ) );
	const distances  = otherAreas.map( ( area ) =>
	( {
		area: area,
		meters: nearestMeters(
			state.tracks.filter( ( track ) => ( track.area === area.id ) ),
			latLng
		),
	} ) );

	const nearby = distances.filter( ( entry ) => ( entry.meters < 1500 ) ).sort( ( first, second ) => first.meters - second.meters );

	if( nearby.length > 0 )
	{
		if(
			confirm
				(
					'You are near "' +
					nearby[ 0 ].area.name +
					'". Record there instead of "' +
					currentArea().name +
					'"?'
				) === true
		)
		{
			setArea( nearby[ 0 ].area.id );
		}

		return;
	}

	if( confirm( 'You are far from "' + currentArea().name + '". Start a new area here?' ) === true )
	{
		const newName = prompt( 'Name for the new area:', 'New area' );

		if( ( newName !== null ) && ( newName.trim() !== '' ) )
		{
			newArea( newName );
		}
	}
}

$( '#area' ).onchange = ( event ) => setArea( event.target.value );

$( '#aNew' ).onclick = () =>
{
	const newName = prompt( 'Name for the new area:' );

	if( ( newName !== null ) && ( newName.trim() !== '' ) )
	{
		newArea( newName );
	}
};

$( '#aRen' ).onclick = () =>
{
	const newName = prompt( 'Rename area:', currentArea().name );

	if( ( newName !== null ) && ( newName.trim() !== '' ) )
	{
		currentArea().name    = newName.trim();
		currentArea().updated = Date.now();
		save( AREAS_KEY, state.areas );
		renderAreas();
		autoSync();
	}
};

// Deleting an area also deletes its tracks - tombstones let other devices do the same
$( '#aDel' ).onclick = () =>
{
	if( state.areas.length < 2 )
	{
		return toast( 'Keep at least one area' );
	}

	const trackCount = areaTracks().length;

	if( confirm( 'Delete "' + currentArea().name + '" and its ' + trackCount + ' track(s)?' ) === true )
	{
		const areaId = state.settings.area;

		state.tracks.filter( ( track ) => ( track.area === areaId ) ).forEach( ( track ) => tombstone( 'track', track.id ) );
		tombstone( 'area', areaId );

		state.tracks = state.tracks.filter( ( track ) => ( track.area !== areaId ) );
		state.areas  = state.areas.filter( ( area ) => ( area.id !== areaId ) );

		save( TRACKS_KEY, state.tracks );
		save( AREAS_KEY, state.areas );
		setArea( state.areas[ 0 ].id );
		autoSync();
	}
};

initSync( { refresh: refresh, isRecording: () => ( activeWalk !== null ) } );
initUsage();

// Boot. An unfinished recording left in storage means the app closed or crashed mid-walk
const unfinishedWalk = load( CURRENT_KEY, null );

if( ( unfinishedWalk !== null )
	&& ( unfinishedWalk.pts !== undefined )
	&& ( unfinishedWalk.pts.length > 1 )
	&& ( confirm( 'Recover an unfinished recording (' + formatKm( trackLength( unfinishedWalk.pts ) ) + ')?' ) === true )
)
{
	if( state.areas.some( ( area ) => ( area.id === unfinishedWalk.area ) ) === false )
	{
		unfinishedWalk.area = state.settings.area;
	}

	unfinishedWalk.updated = Date.now();
	unfinishedWalk.name    = walkName( unfinishedWalk.area );

	state.tracks.push( unfinishedWalk );
	save( TRACKS_KEY, state.tracks );
}

remove( CURRENT_KEY );

refresh();
fitAll();
autoSync();
showVersion();

if( ( 'serviceWorker' in navigator ) === true )
{
	navigator.serviceWorker.register( 'sw.js' ).catch( () => undefined );
}