// Text shown for distances, times, dates and sizes

export const formatKm = ( meters ) => ( meters / 1000 ).toFixed( 2 ) + ' km';

// Clock style time: m:ss, or h:mm:ss from one hour on
export const formatClock = ( seconds ) =>
{
	seconds     = Math.max( 0, Math.round( seconds ) );
	const hours = Math.floor( seconds / 3600 );
	const mins  = Math.floor( ( seconds % 3600 ) / 60 );

	return (
		( ( hours > 0 ) ? hours + ':' + String( mins ).padStart( 2, '0' ) : mins )
		+ ':'
		+ String( seconds % 60 ).padStart( 2, '0' )
	);
};

// Elapsed time as 1h 25m, or 15m under an hour - rounds to the closest minute but never below 1m
export const formatDuration = ( seconds ) =>
{
	const totalMins = Math.max( 1, Math.round( seconds / 60 ) );
	const hours     = Math.floor( totalMins / 60 );
	const mins      = totalMins % 60;

	return ( ( hours > 0 ) ? hours + 'h ' : '' ) + mins + 'm';
};

// Seconds from the start tap to the last point - 0 when the track has no usable times
export const trackSeconds = ( track ) =>
{
	const lastPoint = track.pts[ track.pts.length - 1 ];

	if( ( lastPoint === undefined ) || ( Number.isFinite( track.start ) === false ) || ( track.start <= 0 ) || ( Number.isFinite( lastPoint[ 2 ] ) === false ) )
	{
		return 0;
	}

	return Math.max( 0, lastPoint[ 2 ] - track.start );
};

const hasStart = ( track ) => ( ( Number.isFinite( track.start ) === true ) && ( track.start > 0 ) );

// Date as month/day in the device's own order, eg 11/29 (empty if the track has no start time)
export const shortDate = ( track ) => ( hasStart( track ) === true ) ? new Date( track.start * 1000 ).toLocaleDateString( [], { month: 'numeric', day: 'numeric' } ) : '';

// Date and time with the year, eg 11/29/26, 9:05 AM (empty if the track has no start time)
export const fullDate = ( track ) => ( hasStart( track ) === true ) ? new Date( track.start * 1000 ).toLocaleString( [], { dateStyle: 'short', timeStyle: 'short' } ) : '';

// What to call a track in prompts and labels: its name, else its date
export const trackLabel = ( track ) =>
{
	if( ( track.name || '' ) !== '' )
	{
		return track.name;
	}

	return ( shortDate( track ) !== '' ) ? shortDate( track ) : 'track';
};

// Storage sizes in binary units (1 KB = 1024). localStorage counts characters, which are shown as bytes
export const formatBytes = ( size ) =>
{
	if( size < 1024 )
	{
		return size + ' B';
	}

	if( size < 1024 * 1024 )
	{
		return Math.round( size / 1024 ) + ' KB';
	}

	if( size < 1024 * 1024 * 1024 )
	{
		return ( size / ( 1024 * 1024 ) ).toFixed( 2 ) + ' MB';
	}

	return ( size / ( 1024 * 1024 * 1024 ) ).toFixed( 2 ) + ' GB';
};
