// How much of localStorage the app uses. No page elements here; js/usage.js shows the results
// localStorage holds text, and browsers limit it per site by characters (about 5 million in Chromium,
// Firefox and Safari), so sizes are counted in characters and shown as bytes. The count is exact; the limit is not

import { TRACKS_KEY } from './state.js';

// Assumed limit: browsers do not report it, and finding it by filling the storage would be slow and risky
export const STORAGE_LIMIT = 5 * 1024 * 1024;

// Share of the limit at which the Data tab warns, and warns more strongly
export const WARN_RATIO   = 0.8;
export const DANGER_RATIO = 0.95;

// Keys that belong to this app; anything else is another app on the same site (eg, other GitHub Pages projects)
const APP_PREFIX = 'trailweaver.';

// Characters one track takes inside the stored list; + 1 for the comma that separates it from the next
export const trackSize = ( track ) => JSON.stringify( track ).length + 1;

export const storageLevel = ( ratio ) =>
{
	if( ratio >= DANGER_RATIO )
	{
		return 'danger';
	}

	return ( ratio >= WARN_RATIO ) ? 'warn' : 'ok';
};

// Reads every key once. trackCount is the number of tracks the app holds (state.tracks.length)
// used        : characters of all keys and values on this site, ie, what counts against the limit
// otherApps   : the part of used that is not Trailweaver's
// average     : characters per stored track, taken from the stored list as a whole (0 without tracks)
// room        : how many more tracks of the average size fit (null without tracks)
export const measureStorage = ( trackCount ) =>
{
	let used        = 0;
	let otherApps   = 0;
	let tracksChars = 0;

	try
	{
		for( let i = 0; i < localStorage.length; i++ )
		{
			const key   = localStorage.key( i );
			const value = localStorage.getItem( key );
			const size  = key.length + ( ( value !== null ) ? value.length : 0 );

			used += size;

			if( key.startsWith( APP_PREFIX ) === false )
			{
				otherApps += size;
			}

			if( ( key === TRACKS_KEY ) && ( value !== null ) )
			{
				tracksChars = value.length;
			}
		}
	}
	catch
	{
		// localStorage can be unavailable (private mode); report what was counted
	}

	// The stored list is [ track,track,... ], so remove the brackets before dividing
	const average = ( ( trackCount > 0 ) && ( tracksChars > 2 ) ) ? ( tracksChars - 2 ) / trackCount : 0;
	const ratio   = used / STORAGE_LIMIT;

	return {
		used      : used,
		limit     : STORAGE_LIMIT,
		ratio     : ratio,
		level     : storageLevel( ratio ),
		otherApps : otherApps,
		average   : average,
		room      : ( average > 0 ) ? Math.max( 0, Math.floor( ( STORAGE_LIMIT - used ) / average ) ) : null,
	};
};
