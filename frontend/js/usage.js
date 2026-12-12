// The Storage section of the Data tab: how full localStorage is, how much a track takes, warnings,
// the map tiles and app files kept by the service worker, and the total of both
// It refreshes itself after every save (see onSave in js/state.js) - app.js also calls updateUsage when the Data tab opens

import { $ } from './ui.js';
import { formatBytes } from './format.js';
import { state, onSave, TRACKS_KEY } from './state.js';
import { measureStorage, measureCaches, TILE_LIMIT } from './storage.js';
import { openSizes } from './sizes.js';

// Keys whose last save failed - a later successful save or remove of the same key clears it
const failedKeys = new Set();

let updateTimer = null;

// Counts updates, so a slow cache measurement never overwrites the result of a newer one
let updateCount = 0;

// Whole percent, but "<1%" rather than "0%" once anything is stored
const formatPercent = ( ratio ) => ( ( ratio > 0 ) && ( ratio < 0.005 ) ) ? '<1%' : Math.round( ratio * 100 ) + '%';

const levelMessage = ( level ) =>
{
	if( failedKeys.size > 0 )
	{
		return 'Some changes could not be saved. They are kept only until the app closes, so export all areas (GPX) now, then delete tracks you no longer need.';
	}

	if( level === 'danger' )
	{
		return 'Storage is almost full and new tracks may fail to save. Export your tracks (GPX), then delete some.';
	}

	if( level === 'warn' )
	{
		return 'Storage is getting full. Export your tracks (GPX) and delete the ones you no longer need.';
	}

	return '';
};

export const updateUsage = () =>
{
	clearTimeout( updateTimer );

	const usage = measureStorage( state.tracks.length );
	const level = ( failedKeys.size > 0 ) ? 'danger' : usage.level;

	$( '#stoHead' ).textContent = formatBytes( usage.used ) + ' of ~' + Math.round( usage.limit / ( 1024 * 1024 ) ) + ' MB (' + formatPercent( usage.ratio ) + ')';

	const fill = $( '#stoFill' );

	fill.style.width = Math.min( 100, usage.ratio * 100 ) + '%';
	fill.className   = 'sto-' + level;

	const trackCount = state.tracks.length;
	const infoLines  = [ trackCount + ( ( trackCount === 1 ) ? ' track' : ' tracks' ) ];

	// After a failed save the stored list holds fewer tracks than the app, so the average would be wrong
	if( ( usage.average > 0 ) && ( failedKeys.has( TRACKS_KEY ) === false ) )
	{
		infoLines.push( '~' + formatBytes( Math.round( usage.average ) ) + ' avg per track' );
		infoLines.push( 'Room for ~' + usage.room + ' more' );
	}

	if( usage.otherApps > 0 )
	{
		infoLines.push( formatBytes( usage.otherApps ) + ' used by other apps on this site' );
	}

	$( '#stoInfo' ).textContent = infoLines.join( '\n' );

	const message = $( '#stoMsg' );

	message.textContent = levelMessage( usage.level );
	message.className   = 'hint sto-msg sto-' + level;
	message.hidden      = ( message.textContent === '' );

	// The Data tab button shows a colored dot, so the warning is seen from the other tabs too
	const tabButton = document.querySelector( '.tabs button[data-t="data"]' );

	tabButton.classList.toggle( 'sto-warn', ( level === 'warn' ) );
	tabButton.classList.toggle( 'sto-danger', ( level === 'danger' ) );

	updateCaches( usage.used );
};

// Map tiles and app files, then the total. Asynchronous, so it fills in a moment after the rest
async function updateCaches( localUsed )
{
	const thisUpdate = ++updateCount;
	const cached     = await measureCaches();

	if( thisUpdate !== updateCount )
	{
		return;
	}

	const cacheLines = [];

	if( cached.tiles !== null )
	{
		cacheLines.push( cached.tiles + ' of ' + TILE_LIMIT + ' map tiles' );
	}

	if( cached.usage === null )
	{
		$( '#stoCache' ).textContent = 'Not reported by this browser';
		$( '#stoTotal' ).textContent = '';
	}
	else
	{
		$( '#stoCache' ).textContent = '~' + formatBytes( cached.usage ) + ' as counted by the browser';
		$( '#stoTotal' ).textContent = 'Total on this device: ~' + formatBytes( localUsed + cached.usage );

		if( cached.quota !== null )
		{
			cacheLines.push( 'Of ~' + formatBytes( cached.quota ) + ' the browser allows' );
		}
	}

	$( '#stoCacheInfo' ).textContent = cacheLines.join( '\n' );
}

// Saves come in bursts (eg, a sync saves four keys), so measure once they settle
const scheduleUpdate = ( key, saved ) =>
{
	if( saved === true )
	{
		failedKeys.delete( key );
	}
	else
	{
		failedKeys.add( key );
	}

	clearTimeout( updateTimer );

	updateTimer = setTimeout( updateUsage, 300 );
};

// Call once at start-up
export const initUsage = () =>
{
	onSave( scheduleUpdate );

	$( '#stoSizes' ).onclick = openSizes;

	updateUsage();
};
