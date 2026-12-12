import { distanceMeters, smooth } from './geo.js';

// Path detection. A grid of cell-sized squares is laid over the ground and each track is converted
// into the sequence of cells it passes through. Every step between neighboring cells is a "link"
// A link counts the DIFFERENT tracks that used it or a link next to it (see strength below), and
// links with at least minPasses are paths. Walks that stay within about one cell of each other
// are counted together, which is what merges meandering walks into one path
// The grid only decides WHICH links are paths. They are drawn from the real GPS points of the walks
// themselves, so a path is as smooth as the tracks. To avoid drawing the same stretch several times,
// the walk that follows the most path links draws first, and the other walks only add the links it
// did not cover
// Returns { lines: [{ points, passes }], maxPasses, totalMeters } where points is [[lat, lng], ...]
// and totalMeters is the total length of the paths
export function computePaths( trackList, cellSize, minPasses )
{
	const usable = trackList.filter( ( track ) => ( track.pts.length > 1 ) );

	if( usable.length === 0 )
	{
		return { lines: [], maxPasses: 0, totalMeters: 0 };
	}

	// Local meters around the first point
	const originLat       = usable[ 0 ].pts[ 0 ][ 0 ];
	const originLng       = usable[ 0 ].pts[ 0 ][ 1 ];
	const metersPerDegLng = 111320 * Math.cos( ( originLat * Math.PI ) / 180 );
	const metersPerDegLat = 110540;

	const toLatLng = ( x, y ) => [ originLat + y / metersPerDegLat, originLng + x / metersPerDegLng ];

	// Link key "cellA|cellB" (sorted, so both directions match) -> { from, to, tracks } where from and to
	// are the cells (in the direction of the first track to use the link) and tracks maps the index of each
	// track that used the link to the way it was heading there, [ x, y ] in meters (null if it stood still)
	const linkInfo = new Map();

	// One list per track with its links in walking order: { key, fromCell, toCell, points } where points
	// is the GPS trace of the link. A null entry marks a GPS gap
	const trackLinks = [];

	for( let trackIndex = 0; trackIndex < usable.length; trackIndex++ )
	{
		const track        = usable[ trackIndex ];
		const smoothed     = smooth( track.pts );
		const meterPoints  = smoothed.map( ( point ) => [ ( point[ 1 ] - originLng ) * metersPerDegLng, ( point[ 0 ] - originLat ) * metersPerDegLat ] );
		const cellSequence = [];

		let previousKey = null;

		// x, y is where the track enters the cell - after is the index of the last real point at or before it
		// and onPoint is true when that point is exactly where the track enters the cell
		const addCell = ( x, y, after, onPoint ) =>
		{
			const cellX = Math.floor( x / cellSize );
			const cellY = Math.floor( y / cellSize );
			const key   = cellX + ',' + cellY;

			if( key !== previousKey )
			{
				cellSequence.push( { cell: [ cellX, cellY ], x: x, y: y, after: after, onPoint: onPoint } );

				previousKey = key;
			}
		};

		addCell( meterPoints[ 0 ][ 0 ], meterPoints[ 0 ][ 1 ], 0, true );

		for( let i = 1; i < meterPoints.length; i++ )
		{
			const deltaX = meterPoints[ i ][ 0 ] - meterPoints[ i - 1 ][ 0 ];
			const deltaY = meterPoints[ i ][ 1 ] - meterPoints[ i - 1 ][ 1 ];
			const gap    = Math.hypot( deltaX, deltaY );

			// A jump over 250 m is a GPS gap: break the sequence instead of drawing a straight line
			if( gap > 250 )
			{
				cellSequence.push( null );

				previousKey = null;

				addCell( meterPoints[ i ][ 0 ], meterPoints[ i ][ 1 ], i, true );

				continue;
			}

			// Half-cell steps so no cell is skipped between distant points
			const steps = Math.max( 1, Math.ceil( gap / ( cellSize / 2 ) ) );

			for( let step = 1; step <= steps; step++ )
			{
				const isPoint = ( step === steps );

				addCell( meterPoints[ i - 1 ][ 0 ] + ( deltaX * step ) / steps, meterPoints[ i - 1 ][ 1 ] + ( deltaY * step ) / steps, isPoint ? i : ( i - 1 ), isPoint );
			}
		}

		// The way the track is heading at a link: from about 1.5 cells before it to about 1.5 cells after it,
		// which smooths over the zigzag of single GPS fixes. Returns [ x, y ] or null
		const headingAt = ( fromEntry, toEntry ) =>
		{
			const reach = cellSize * 1.5;

			let back     = [ fromEntry.x, fromEntry.y ];
			let traveled = 0;

			for( let i = fromEntry.after; ( i >= 0 ) && ( traveled < reach ); i-- )
			{
				const step = Math.hypot( back[ 0 ] - meterPoints[ i ][ 0 ], back[ 1 ] - meterPoints[ i ][ 1 ] );

				if( step > 250 )
				{
					break;
				}

				traveled += step;
				back = meterPoints[ i ];
			}

			let ahead = [ toEntry.x, toEntry.y ];

			traveled = 0;

			for( let i = toEntry.after + 1; ( i < meterPoints.length ) && ( traveled < reach ); i++ )
			{
				const step = Math.hypot( ahead[ 0 ] - meterPoints[ i ][ 0 ], ahead[ 1 ] - meterPoints[ i ][ 1 ] );

				if( step > 250 )
				{
					break;
				}

				traveled += step;
				ahead = meterPoints[ i ];
			}

			const deltaX = ahead[ 0 ] - back[ 0 ];
			const deltaY = ahead[ 1 ] - back[ 1 ];
			const length = Math.hypot( deltaX, deltaY );

			return ( length > 0.001 ) ? [ deltaX / length, deltaY / length ] : null;
		};

		// Each link counts once per track, so pacing over the same ground is still one walk
		const seen  = new Set();
		const links = [];

		for( let i = 1; i < cellSequence.length; i++ )
		{
			const fromEntry = cellSequence[ i - 1 ];
			const toEntry   = cellSequence[ i ];

			if( ( fromEntry === null ) || ( toEntry === null ) )
			{
				links.push( null );

				continue;
			}

			const fromKey = fromEntry.cell.join( ',' );
			const toKey   = toEntry.cell.join( ',' );
			const linkKey = ( fromKey < toKey ) ? fromKey + '|' + toKey : toKey + '|' + fromKey;

			if( seen.has( linkKey ) === false )
			{
				seen.add( linkKey );

				if( linkInfo.has( linkKey ) === false )
				{
					linkInfo.set( linkKey, { from: fromEntry.cell, to: toEntry.cell, tracks: new Map() } );
				}

				linkInfo.get( linkKey ).tracks.set( trackIndex, headingAt( fromEntry, toEntry ) );
			}

			// The trace of the link runs from where the track enters the first cell to where it enters the second
			const points = [ toLatLng( fromEntry.x, fromEntry.y ) ];

			for( let p = fromEntry.after + 1; p <= toEntry.after; p++ )
			{
				points.push( [ smoothed[ p ][ 0 ], smoothed[ p ][ 1 ] ] );
			}

			// A track that enters the second cell exactly on a real point already has that point in the list
			if( toEntry.onPoint === false )
			{
				points.push( toLatLng( toEntry.x, toEntry.y ) );
			}

			links.push( { key: linkKey, fromCell: fromEntry.cell, toCell: toEntry.cell, points: points } );
		}

		trackLinks.push( links );
	}

	// Walks never retrace the exact same cells, so a link is also supported by the links beside it. A link
	// supports another when both of its ends are in or next to the other's ends and the track heads about
	// the same way there (within 45 degrees, either direction), so walks that cross do not count as one path
	// strength.get( key ) is the number of DIFFERENT tracks supporting the link, itself included
	const linksAtCell = new Map();

	for( const info of linkInfo.values() )
	{
		for( const cell of [ info.from, info.to ] )
		{
			const cellKey = cell[ 0 ] + ',' + cell[ 1 ];

			if( linksAtCell.has( cellKey ) === false )
			{
				linksAtCell.set( cellKey, [] );
			}

			linksAtCell.get( cellKey ).push( info );
		}
	}

	const isNext   = ( one, other ) => ( ( Math.abs( one[ 0 ] - other[ 0 ] ) <= 1 ) && ( Math.abs( one[ 1 ] - other[ 1 ] ) <= 1 ) );
	const strength = new Map();

	// Headings are compared as directions of travel in either sense, so a walk coming back counts too
	const sameWay = ( one, other ) => ( ( one === null ) || ( other === null ) || ( Math.abs( one[ 0 ] * other[ 0 ] + one[ 1 ] * other[ 1 ] ) >= 0.7 ) );

	for( const [ linkKey, info ] of linkInfo )
	{
		const supporters = new Set( info.tracks.keys() );
		const heading    = info.tracks.values().next().value;

		for( let deltaX = -1; deltaX <= 1; deltaX++ )
		{
			for( let deltaY = -1; deltaY <= 1; deltaY++ )
			{
				const nearby = linksAtCell.get( ( info.from[ 0 ] + deltaX ) + ',' + ( info.from[ 1 ] + deltaY ) );

				if( nearby === undefined )
				{
					continue;
				}

				for( const other of nearby )
				{
					const alongWay = ( isNext( info.from, other.from ) === true ) && ( isNext( info.to, other.to ) === true );
					const backWay  = ( isNext( info.from, other.to ) === true ) && ( isNext( info.to, other.from ) === true );

					if( ( alongWay === false ) && ( backWay === false ) )
					{
						continue;
					}

					for( const [ trackIndex, otherHeading ] of other.tracks )
					{
						if( sameWay( heading, otherHeading ) === true )
						{
							supporters.add( trackIndex );
						}
					}
				}
			}
		}

		strength.set( linkKey, supporters.size );
	}

	const isPath = ( link ) => ( ( link !== null ) && ( strength.get( link.key ) >= minPasses ) );

	// Tracks that follow the most path links come first
	const pathLinkCounts = trackLinks.map( ( links ) => links.filter( isPath ).length );
	const order          = trackLinks.map( ( links, index ) => index ).sort( ( a, b ) => pathLinkCounts[ b ] - pathLinkCounts[ a ] );

	// Cells already drawn through. A link is skipped when both of its cells are in or next to them,
	// because walks within about one cell of each other count as the same path
	const drawnCells = new Set();

	const isDrawnNear = ( cell ) =>
	{
		for( let deltaX = -1; deltaX <= 1; deltaX++ )
		{
			for( let deltaY = -1; deltaY <= 1; deltaY++ )
			{
				if( drawnCells.has( ( cell[ 0 ] + deltaX ) + ',' + ( cell[ 1 ] + deltaY ) ) === true )
				{
					return true;
				}
			}
		}

		return false;
	};

	// Join the links each track draws into lines. A line ends where the track stops following path
	// links, at a GPS gap, or where the pass count changes (the color and thickness follow the pass count)
	const lines = [];

	let maxPasses   = 0;
	let totalMeters = 0;

	// A track may cross up to this many links that are not paths and still continue the same line, which
	// closes short breaks where the walks drifted apart
	const BRIDGE_LINKS = 2;

	for( const index of order )
	{
		const newCells = [];
		let line       = null;
		let bridge     = [];

		for( const link of trackLinks[ index ] )
		{
			if( ( isPath( link ) === false ) || ( ( isDrawnNear( link.fromCell ) === true ) && ( isDrawnNear( link.toCell ) === true ) ) )
			{
				if( ( line !== null ) && ( link !== null ) && ( bridge.length < BRIDGE_LINKS ) )
				{
					bridge.push( link );
				}
				else
				{
					line   = null;
					bridge = [];
				}

				continue;
			}

			const passes = strength.get( link.key );

			// The links crossed since the last path link are drawn too, as part of the line they join
			if( ( line !== null ) && ( bridge.length > 0 ) )
			{
				for( const crossed of bridge )
				{
					for( let i = 1; i < crossed.points.length; i++ )
					{
						line.points.push( crossed.points[ i ] );

						totalMeters += distanceMeters( crossed.points[ i - 1 ], crossed.points[ i ] );
					}

					newCells.push( crossed.fromCell, crossed.toCell );
				}
			}

			bridge = [];

			if( ( line === null ) || ( line.passes !== passes ) )
			{
				line = { points: [ link.points[ 0 ] ], passes: passes };

				lines.push( line );
			}

			for( let i = 1; i < link.points.length; i++ )
			{
				line.points.push( link.points[ i ] );

				totalMeters += distanceMeters( link.points[ i - 1 ], link.points[ i ] );
			}

			newCells.push( link.fromCell, link.toCell );

			maxPasses = Math.max( maxPasses, passes );
		}

		// Marked only after the whole track, so its own links never hide each other
		for( const cell of newCells )
		{
			drawnCells.add( cell[ 0 ] + ',' + cell[ 1 ] );
		}
	}

	return { lines: lines, maxPasses: maxPasses, totalMeters: totalMeters };
}