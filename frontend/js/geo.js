// Geometry on [lat, lng] points

// Haversine distance in meters between [lat, lng] points - extra array elements are ignored
export function distanceMeters( from, to )
{
	const earthRadius = 6371000;
	const degToRad    = Math.PI / 180;
	const deltaLat    = ( to[ 0 ] - from[ 0 ] ) * degToRad;
	const deltaLng    = ( to[ 1 ] - from[ 1 ] ) * degToRad;
	const haversine =
		Math.sin( deltaLat / 2 ) ** 2
		+ Math.cos( from[ 0 ] * degToRad )
		* Math.cos( to[ 0 ] * degToRad )
		* Math.sin( deltaLng / 2 ) ** 2;

	return 2 * earthRadius * Math.asin( Math.sqrt( haversine ) );
}

export const trackLength = ( points ) =>
{
	let meters = 0;

	for( let i = 1; i < points.length; i++ )
	{
		meters += distanceMeters( points[ i - 1 ], points[ i ] );
	}

	return meters;
};

// 3-point moving average to calm GPS jitter - the end points are kept as they are
export function smooth( points )
{
	if( points.length < 3 )
	{
		return points;
	}

	const smoothed = [];

	for( let i = 0; i < points.length; i++ )
	{
		if( ( i === 0 ) || ( i === points.length - 1 ) )
		{
			smoothed.push( points[ i ] );
		}
		else
		{
			smoothed.push
				( [
					( points[ i - 1 ][ 0 ] + points[ i ][ 0 ] + points[ i + 1 ][ 0 ] ) / 3,
					( points[ i - 1 ][ 1 ] + points[ i ][ 1 ] + points[ i + 1 ][ 1 ] ) / 3,
				] );
		}
	}

	return smoothed;
}