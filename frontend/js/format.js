// Text shown for distances and times

export const formatKm = ( meters ) => ( meters / 1000 ).toFixed( 2 ) + ' km';

// Clock style time: m:ss, or h:mm:ss from one hour on
export const formatClock = ( seconds ) =>
{
	seconds     = Math.max( 0, Math.round( seconds ) );
	const hours = Math.floor( seconds / 3600 );
	const mins  = Math.floor( ( seconds % 3600 ) / 60 );

	return (
		( ( hours > 0 ) ? hours + ':' + String( mins ).padStart( 2, '0' ) : mins ) +
		':' +
		String( seconds % 60 ).padStart( 2, '0' )
	);
};

// Elapsed time as 1h 25m, or 15m under an hour; rounds to the closest minute but never below 1m
export const formatDuration = ( seconds ) =>
{
	const totalMins = Math.max( 1, Math.round( seconds / 60 ) );
	const hours     = Math.floor( totalMins / 60 );
	const mins      = totalMins % 60;

	return ( ( hours > 0 ) ? hours + 'h ' : '' ) + mins + 'm';
};

// Seconds from the start tap to the last point; 0 when the track has no usable times
export const trackSeconds = ( track ) =>
{
	const lastPoint = track.pts[ track.pts.length - 1 ];

	if( ( lastPoint === undefined ) || ( Number.isFinite( track.start ) === false ) || ( track.start <= 0 ) || ( Number.isFinite( lastPoint[ 2 ] ) === false ) )
	{
		return 0;
	}

	return Math.max( 0, lastPoint[ 2 ] - track.start );
};