// Getting data in and out of the app: file downloads, GeoJSON export and GPX import
// These functions take data and return results - app.js keeps the data, saves it and redraws

import { parseGpx } from './gpx.js';
import { buildIndex, addToIndex, isDuplicate } from './tracks.js';

export function download( fileName, text, type )
{
	const link = document.createElement( 'a' );

	link.href     = URL.createObjectURL( new Blob( [ text ], { type: type } ) );
	link.download = fileName;

	link.click();

	setTimeout( () => URL.revokeObjectURL( link.href ), 1000 );
}

// A name as part of a file name: every run of characters that are not letters or digits becomes one underscore
export const safeFileName = ( name ) => name.replace( /[^\p{L}\p{N}]+/gu, '_' );

// The detected paths as GeoJSON text. Coordinates are [longitude, latitude], the reverse of the internal [lat, lng]
export const buildGeoJson = ( lines ) =>
{
	const features = lines.map( ( line ) =>
	( {
		type       : 'Feature',
		properties : { passes: line.passes },
		geometry   :
		{
			type        : 'LineString',
			coordinates : line.points.map( ( point ) => [ point[ 1 ], point[ 0 ] ] ),
		},
	} ) );

	return JSON.stringify( { type: 'FeatureCollection', features: features } );
};

// Turns GPX files into new tracks. entries is [ { fileName, text }, ... ]. Nothing passed in is changed:
// the caller adds the returned tracks and areas to its own lists
// A track already stored, or repeated in the files, is skipped - a track whose file names an area
// goes into that area, which is created when it does not exist yet - any other track goes into defaultArea
export const importGpx = ( entries, existingTracks, existingAreas, defaultArea ) =>
{
	const knownTracks = buildIndex( existingTracks );
	const newTracks   = [];
	const newAreas    = [];
	let skipped       = 0;

	for( const entry of entries )
	{
		for( const parsed of parseGpx( entry.text ) )
		{
			if( isDuplicate( knownTracks, parsed ) === true )
			{
				skipped++;

				continue;
			}

			let importArea;

			if( parsed.areaName !== '' )
			{
				importArea = existingAreas.find( ( area ) => ( area.name === parsed.areaName ) )
					|| newAreas.find( ( area ) => ( area.name === parsed.areaName ) );

				if( importArea === undefined )
				{
					importArea = { id: 'a' + Date.now() + '_' + newTracks.length, name: parsed.areaName, updated: Date.now() };

					newAreas.push( importArea );
				}
			}

			// "+ newTracks.length" keeps ids unique within one import
			const track =
			{
				area    : ( importArea !== undefined ) ? importArea.id : defaultArea,
				updated : Date.now(),
				id      : Date.now() + newTracks.length,
				name    : ( parsed.name !== '' ) ? parsed.name : entry.fileName,
				start   : parsed.pts[ 0 ][ 2 ],
				visible : true,
				pts     : parsed.pts,
			};

			newTracks.push( track );
			addToIndex( knownTracks, track );
		}
	}

	return { tracks: newTracks, areas: newAreas, skipped: skipped };
};