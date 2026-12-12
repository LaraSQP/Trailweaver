// How much storage the app uses: localStorage for tracks and settings, and the service worker caches
// for map tiles and app files. No page elements here - js/usage.js shows the results
// localStorage holds text, and browsers limit it per site by characters (about 5 million in Chromium,
// Firefox and Safari), so sizes are counted in characters and shown as bytes. The count is exact - the limit is not

import { TRACKS_KEY } from './state.js';

// Assumed limit: browsers do not report it, and finding it by filling the storage would be slow and risky
export const STORAGE_LIMIT = 5 * 1024 * 1024;

// Share of the limit at which the Data tab warns, and warns more strongly
export const WARN_RATIO   = 0.8;
export const DANGER_RATIO = 0.95;

// Keys that belong to this app - anything else is another app on the same site (eg, other GitHub Pages projects)
const APP_PREFIX = 'trailweaver.';

// Characters one track takes inside the stored list - + 1 for the comma that separates it from the next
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
		// localStorage can be unavailable (private mode) - report what was counted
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

// Maximum number of cached map tiles - must match the limit in sw.js
export const TILE_LIMIT = 1500;

// The map tiles and app files kept by sw.js. Cache storage has its own quota, far larger than localStorage's,
// and the browser only reports its size as an estimate. Cross-origin tiles are counted with padding
// (their real size is hidden from scripts), so the figure is what the browser charges, not the bytes on disk
// usage : bytes as reported by the browser, without localStorage (null when the browser does not report it)
// quota : bytes the browser lets this site use for it (null when unknown)
// tiles : number of cached map tiles (null when caches are unavailable)
export const measureCaches = async () =>
{
	const result = { usage: null, quota: null, tiles: null };

	try
	{
		const estimate = await navigator.storage.estimate();

		// usageDetails (Chromium, including Brave) splits the total by kind and never includes localStorage
		if( estimate.usageDetails !== undefined )
		{
			result.usage = Object.values( estimate.usageDetails ).reduce( ( sum, size ) => sum + size, 0 );
		}
		else
		{
			result.usage = estimate.usage;
		}

		result.quota = estimate.quota;
	}
	catch
	{
		// navigator.storage needs HTTPS and is missing in some browsers
	}

	try
	{
		// Looked up by prefix so a new cache version in sw.js needs no change here - caches.open would create a missing cache
		const tileCaches = ( await caches.keys() ).filter( ( cacheName ) => cacheName.startsWith( 'trailweaver-tiles-' ) );

		result.tiles = 0;

		for( const cacheName of tileCaches )
		{
			result.tiles += ( await ( await caches.open( cacheName ) ).keys() ).length;
		}
	}
	catch
	{
		// Cache storage needs HTTPS
	}

	return result;
};
