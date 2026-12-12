// The data the app saves, all in one object: state.tracks, state.areas, state.settings, state.server and state.tombstones
// A file that imports a variable cannot assign to it, but any file can assign to a property, as in state.tracks = ...,
// so this is what lets code that changes the data live outside app.js

import { toast } from './ui.js';

export const TRACKS_KEY     = 'trailweaver.tracks.v1';
export const CURRENT_KEY    = 'trailweaver.current.v1';
export const SETTINGS_KEY   = 'trailweaver.settings.v1';
export const AREAS_KEY      = 'trailweaver.areas.v1';
export const SERVER_KEY     = 'trailweaver.server.v1';
export const TOMBSTONES_KEY = 'trailweaver.tomb.v1';

// localStorage can throw (private mode) or hold bad JSON, so always fall back
export const load = ( key, fallback ) =>
{
	try
	{
		const raw = localStorage.getItem( key );

		return ( raw !== null ) ? JSON.parse( raw ) : fallback;
	}
	catch
	{
		return fallback;
	}
};

// Called after every save and remove as listener( key, saved ), so the storage section can refresh itself
const saveListeners = [];

export const onSave = ( listener ) => saveListeners.push( listener );

const notifySave = ( key, saved ) => saveListeners.forEach( ( listener ) => listener( key, saved ) );

// A full localStorage throws QuotaExceededError - older browsers only set code 22
const isQuotaError = ( error ) => ( ( error instanceof DOMException ) && ( ( error.name === 'QuotaExceededError' ) || ( error.code === 22 ) ) );

// Returns false when the value could not be written. localStorage then still holds the previous value,
// while state keeps the new one, so nothing is lost until the app closes and an export still includes it
export const save = ( key, value ) =>
{
	let saved = true;

	try
	{
		localStorage.setItem( key, JSON.stringify( value ) );
	}
	catch( error )
	{
		saved = false;

		toast( ( isQuotaError( error ) === true ) ? 'Storage full – export your tracks now, then delete some' : 'Could not save – export your tracks now', 6000 );
	}

	notifySave( key, saved );

	return saved;
};

export const remove = ( key ) =>
{
	localStorage.removeItem( key );

	notifySave( key, true );
};

// Data saved by older versions may lack "updated" - treat that as 0
export const updatedOf = ( item ) => ( ( item.updated === undefined ) ? 0 : item.updated );

// Defaults for the three path sliders, also used by the "Reset to defaults" button
// They are practical starting points for walking, not measured values - tune them to your terrain
// cell (meters): grid size used to decide that two walks went the same way. Phone GPS typically
//   drifts 3 to 10 m in the open, so 12 m lets repeated walks of one trail share cells, while
//   trails about 25 m or more apart stay separate. Raise it under tree cover or in canyons
// minp (walks): distinct walks that must use a link before it counts as a path. One walk is just a
//   walk, and two can be a coincidence or an out-and-back, so 3 means the route is really reused
// maxacc (meters): fixes with a reported error above this are dropped while recording. Over 25 m
//   is usually a coarse network position or a poor sky view that would draw false jumps, while
//   weaker but usable fixes under foliage are kept
export const PATH_DEFAULTS = { cell: 12, minp: 3, maxacc: 25 };

// Stored settings override the defaults - showRaw and area are not path sliders, so they are not reset
// server.pull: server clock (ms) from the last sync, sent back as "since"
// server.push: device clock (ms) when the last sync started - items updated after it are unsent
export const state =
{
	tracks     : load( TRACKS_KEY, [] ),
	areas      : load( AREAS_KEY, null ),
	settings   : Object.assign( { ...PATH_DEFAULTS, showRaw: true, area: null }, load( SETTINGS_KEY, {} ) ),
	server     : Object.assign( { url: '', token: '', pull: 0, push: 0 }, load( SERVER_KEY, {} ) ),
	tombstones : load( TOMBSTONES_KEY, [] ),
};

// Migration for data without areas or timestamps. The fixed 'default' id lets devices share one default area when synced
if( ( Array.isArray( state.areas ) === false ) || ( state.areas.length === 0 ) )
{
	state.areas = [ { id: 'default', name: 'My area', updated: Date.now() } ];

	save( AREAS_KEY, state.areas );
}

for( const track of state.tracks )
{
	if( ( track.area === undefined ) || ( track.area === '' ) )
	{
		track.area = state.areas[ 0 ].id;
	}

	if( ( track.updated === undefined ) || ( track.updated === 0 ) )
	{
		track.updated = Date.now();
	}
}

for( const area of state.areas )
{
	if( ( area.updated === undefined ) || ( area.updated === 0 ) )
	{
		area.updated = Date.now();
	}
}

if( state.areas.some( ( area ) => ( area.id === state.settings.area ) ) === false )
{
	state.settings.area = state.areas[ 0 ].id;

	save( SETTINGS_KEY, state.settings );
}

save( TRACKS_KEY, state.tracks );