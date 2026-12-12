// Optional sync with api.php - it does nothing until a token is entered. Each sync uploads items
// changed since the last one, then merges what the server changed (newer "updated" wins)
// Deletions travel as tombstones because a deleted item no longer exists to upload

import { $, toast } from './ui.js';
import { state, save, updatedOf, TRACKS_KEY, AREAS_KEY, SETTINGS_KEY, SERVER_KEY, TOMBSTONES_KEY } from './state.js';

// Upload limits per request. A point is about 34 bytes of JSON, so 40000 points stay under 1.5 MB,
// which fits hosts with a 2 MB post_max_size
const MAX_CHUNK_TRACKS = 20;
const MAX_CHUNK_POINTS = 40000;

let isSyncing = false;

// What sync needs from app.js, handed over by initSync(): refresh() redraws everything, isRecording() says if a walk is being recorded
let app = null;

// Device ids are numbers, server ids are strings
const sameId    = ( first, second ) => ( String( first ) === String( second ) );
const serverUrl = () => ( state.server.url.trim() !== '' ) ? state.server.url.trim() : new URL( 'api.php', location.href ).href;

const setStatus = ( message ) =>
{
	$( '#srvStatus' ).textContent = message;
};

// The kind is stored under the key "t", which api.php reads
export function tombstone( kind, id )
{
	state.tombstones.push( { t: kind, id: String( id ), updated: Date.now() } );
	
	save( TOMBSTONES_KEY, state.tombstones );
}

export const autoSync = () =>
{
	if( state.server.token !== '' )
	{
		syncNow( false );
	}
};

// "manual" is true when a button started the sync - only then are results shown as toasts
async function syncNow( manual )
{
	if( state.server.token === '' )
	{
		if( manual === true )
		{
			toast( 'Enter your secret token first' );
		}

		return;
	}

	if( isSyncing === true )
	{
		return;
	}

	// Never sync mid-recording
	if( app.isRecording() === true )
	{
		if( manual === true )
		{
			toast( 'Stop recording first, it syncs automatically afterwards' );
		}

		return;
	}

	isSyncing = true;

	setStatus( 'Syncing…' );

	// Taken before collecting changes, so anything modified during the sync is sent next time
	const startedAt = Date.now() - 1;

	try
	{
		const changedAreas     = state.areas.filter( ( area ) => updatedOf( area ) > state.server.push );
		const changedTracks    = state.tracks.filter( ( track ) => updatedOf( track ) > state.server.push );
		const deletions        = state.tombstones.filter( ( deletion ) => ( deletion.updated > state.server.push ) );
		const changedFavorites = state.tracks.filter( ( track ) => ( ( track.favUpdated === undefined ) ? 0 : track.favUpdated ) > state.server.push );
		const toPayload        = ( track ) =>
		( {
			id      : String( track.id ),
			area    : track.area,
			name    : track.name,
			start   : ( Number.isFinite( track.start ) === true ) ? track.start : 0,
			updated : track.updated,
			pts     : track.pts,
		} );

		// Upload in chunks limited by track count and by point count - a single track over the point
		// limit goes alone. Only the last request asks for the server's changes (since is set);
		// earlier ones send since: null, meaning "store only"
		const chunks    = [];
		let chunkPoints = 0;

		for( const track of changedTracks )
		{
			const lastChunk = chunks[ chunks.length - 1 ];

			if( ( lastChunk === undefined ) || ( lastChunk.length >= MAX_CHUNK_TRACKS ) || ( chunkPoints + track.pts.length > MAX_CHUNK_POINTS ) )
			{
				chunks.push( [] );

				chunkPoints = 0;
			}

			chunks[ chunks.length - 1 ].push( track );

			chunkPoints += track.pts.length;
		}

		if( chunks.length === 0 )
		{
			chunks.push( [] );
		}

		let reply;

		for( let i = 0; i < chunks.length; i++ )
		{
			const isFirst = ( i === 0 );
			const isLast  = ( i === ( chunks.length - 1 ) );
			const body =
			{
				since   : ( isLast === true ) ? state.server.pull : null,
				areas   : ( isFirst === true ) ? changedAreas : [],
				deleted : ( isFirst === true ) ? deletions : [],
				tracks  : chunks[ i ].map( toPayload ),
				favs    : ( isLast === true ) ? changedFavorites.map( ( track ) => ( { id: String( track.id ), favorite: ( track.favorite === true ) } ) ) : [],
			};
			const httpResponse = await fetch( serverUrl(),
				{
					method  : 'POST',
					headers : { 'Content-Type': 'application/json', 'X-TW-Token': state.server.token },
					body    : JSON.stringify( body ),
				} );

			if( httpResponse.ok === false )
			{
				let errorMessage = 'server error ' + httpResponse.status;
				try
				{
					const errorBody = await httpResponse.json();

					if( errorBody.error !== undefined )
					{
						errorMessage = errorBody.error;
					}
				}
				catch
				{
					// The error body was not JSON
				}
				throw new Error( errorMessage );
			}

			reply = await httpResponse.json();
		}

		// Merge the server's changes. A deletion is ignored if the local copy is newer, and the last area is never removed
		let changed       = false;
		const serverAreas = ( reply.areas === undefined ) ? [] : reply.areas;

		for( const serverArea of serverAreas )
		{
			const index = state.areas.findIndex( ( area ) => sameId( area.id, serverArea.id ) );

			if( serverArea.deleted === true )
			{
				if( ( index >= 0 ) && ( state.areas.length > 1 ) && ( updatedOf( state.areas[ index ] ) <= serverArea.updated ) )
				{
					state.areas.splice( index, 1 );

					changed = true;
				}
			}
			else if( index < 0 )
			{
				state.areas.push( { id: serverArea.id, name: serverArea.name, updated: serverArea.updated } );

				changed = true;
			}
			else if( serverArea.updated > updatedOf( state.areas[ index ] ) )
			{
				state.areas[ index ].name    = serverArea.name;
				state.areas[ index ].updated = serverArea.updated;
				changed                      = true;
			}
		}

		const serverTracks = ( reply.tracks === undefined ) ? [] : reply.tracks;

		for( const serverTrack of serverTracks )
		{
			const index = state.tracks.findIndex( ( track ) => sameId( track.id, serverTrack.id ) );

			if( serverTrack.deleted === true )
			{
				if( ( index >= 0 ) && ( updatedOf( state.tracks[ index ] ) <= serverTrack.updated ) )
				{
					state.tracks.splice( index, 1 );

					changed = true;
				}
			}
			else if( index < 0 )
			{
				state.tracks.push
					( {
						id      : serverTrack.id,
						area    : serverTrack.area,
						name    : serverTrack.name,
						start   : serverTrack.start,
						visible : true,
						updated : serverTrack.updated,
						pts     : serverTrack.pts,
					} );

				changed = true;
			}
			else if( serverTrack.updated > updatedOf( state.tracks[ index ] ) )
			{
				// Points never change after recording, so only these fields are updated
				Object.assign( state.tracks[ index ], { area: serverTrack.area, name: serverTrack.name, updated: serverTrack.updated } );

				changed = true;
			}
		}

		// The server returns the ids of all favorites - the flags follow it, except ones toggled during this sync
		if( reply.favs !== undefined )
		{
			const serverFavorites = new Set( reply.favs.map( String ) );

			for( const track of state.tracks )
			{
				if( ( ( track.favUpdated === undefined ) ? 0 : track.favUpdated ) > startedAt )
				{
					continue;
				}

				const isFavorite = serverFavorites.has( String( track.id ) );

				if( ( track.favorite === true ) !== isFavorite )
				{
					track.favorite = isFavorite;

					changed = true;
				}
			}
		}

		// Tracks whose area was deleted elsewhere move to the first area
		for( const track of state.tracks )
		{
			if( state.areas.some( ( area ) => sameId( area.id, track.area ) ) === false )
			{
				track.area = state.areas[ 0 ].id;
			}
		}

		if( state.areas.some( ( area ) => ( area.id === state.settings.area ) ) === false )
		{
			state.settings.area = state.areas[ 0 ].id;

			save( SETTINGS_KEY, state.settings );
		}

		state.server.pull = reply.now;
		state.server.push = startedAt;

		save( SERVER_KEY, state.server );
		save( TRACKS_KEY, state.tracks );
		save( AREAS_KEY, state.areas );

		if( changed === true )
		{
			app.refresh();
		}

		setStatus( 'Synced ' + new Date().toLocaleTimeString() + ' · sent ' + changedTracks.length + ' track(s)' );

		if( manual === true )
		{
			toast( 'Synced' );
		}
	}
	catch( error )
	{
		setStatus( 'Sync failed: ' + error.message );

		if( manual === true )
		{
			toast( 'Sync failed: ' + error.message );
		}
	}
	finally
	{
		isSyncing = false;
	}
}

// Call once at start-up: shows the saved server settings and wires the Data tab buttons and the "back online" sync
export const initSync = ( hooks ) =>
{
	app = hooks;

	$( '#srvUrl' ).value = state.server.url;
	$( '#srvTok' ).value = state.server.token;

	if( state.server.token !== '' )
	{
		setStatus( 'Ready. Last sync: ' + ( ( state.server.pull > 0 ) ? new Date( state.server.pull ).toLocaleString() : 'never' ) );
	}

	// Changing the server or token resets the markers so the next sync transfers everything
	$( '#srvSave' ).onclick = () =>
	{
		const url   = $( '#srvUrl' ).value.trim();
		const token = $( '#srvTok' ).value.trim();

		if( ( url !== state.server.url ) || ( token !== state.server.token ) )
		{
			state.server.pull = 0;
			state.server.push = 0;
		}

		state.server.url   = url;
		state.server.token = token;

		save( SERVER_KEY, state.server );
		syncNow( true );
	};

	$( '#srvNow' ).onclick = () => syncNow( true );

	window.addEventListener( 'online', autoSync );
};