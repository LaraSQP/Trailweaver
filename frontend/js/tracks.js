// Finding out whether two tracks are the same walk, by comparing their points

// Coordinates closer than this (degrees, about 1 meter) count as the same point, because other apps round them differently
const SAME_POINT = 0.00001;

const samePoint = ( first, second ) => ( ( Math.abs( first[ 0 ] - second[ 0 ] ) <= SAME_POINT ) && ( Math.abs( first[ 1 ] - second[ 1 ] ) <= SAME_POINT ) );

// Time of the first point in whole seconds - 0 when it has none, as in GPX files without times
const startTime = ( track ) => ( ( Number.isFinite( track.pts[ 0 ][ 2 ] ) === true ) ? Math.round( track.pts[ 0 ][ 2 ] ) : 0 );

// A series of tests, cheapest first. The first one that fails means they are different tracks
const sameTrack = ( first, second ) =>
{
	if( startTime( first ) !== startTime( second ) )
	{
		return false;
	}

	if( first.pts.length !== second.pts.length )
	{
		return false;
	}

	const lastIndex   = first.pts.length - 1;
	const middleIndex = Math.floor( first.pts.length / 2 );

	if( ( samePoint( first.pts[ 0 ], second.pts[ 0 ] ) === false ) || ( samePoint( first.pts[ lastIndex ], second.pts[ lastIndex ] ) === false ) || ( samePoint( first.pts[ middleIndex ], second.pts[ middleIndex ] ) === false ) )
	{
		return false;
	}

	// Everything agrees so far, so confirm with every point
	for( let i = 0; i < first.pts.length; i++ )
	{
		if( samePoint( first.pts[ i ], second.pts[ i ] ) === false )
		{
			return false;
		}
	}

	return true;
};

// Tracks grouped by the time of their first point, so a new track is only compared with the few that start at the same time
export const addToIndex = ( index, track ) =>
{
	if( track.pts.length === 0 )
	{
		return;
	}

	const key    = startTime( track );
	const bucket = index.get( key );

	if( bucket === undefined )
	{
		index.set( key, [ track ] );
	}
	else
	{
		bucket.push( track );
	}
};

export const buildIndex = ( trackList ) =>
{
	const index = new Map();

	for( const track of trackList )
	{
		addToIndex( index, track );
	}

	return index;
};

// Only the points of the track are used, so a track that has just been read from a file can be tested
export const isDuplicate = ( index, track ) =>
{
	if( track.pts.length === 0 )
	{
		return false;
	}

	const bucket = index.get( startTime( track ) );

	if( bucket === undefined )
	{
		return false;
	}

	return bucket.some( ( other ) => sameTrack( other, track ) );
};