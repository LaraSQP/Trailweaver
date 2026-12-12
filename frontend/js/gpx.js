// Builds the GPX text for a list of tracks. Each track gets <type>trailweaver:AreaName</type> so
// importing the file restores its area - areaNameOf( areaId ) gives the name of that area, or '' when it has none
export const buildGpx = ( trackList, areaNameOf ) =>
{
	const escapeXml = ( text ) => String( text ).replace( /&/g, '&amp;' ).replace( /</g, '&lt;' );
	const trackXml  = [];

	for( const track of trackList )
	{
		const areaName = areaNameOf( track.area );

		let segment = '';

		for( const point of track.pts )
		{
			const hasTime = ( Number.isFinite( point[ 2 ] ) === true ) && ( point[ 2 ] !== 0 );
			const timeTag = ( hasTime === true ) ? `<time>${new Date( point[ 2 ] * 1000 ).toISOString()}</time>` : '';

			segment += `<trkpt lat = "${point[ 0 ]}" lon="${point[ 1 ]}">${timeTag}</trkpt>`;
		}

		trackXml.push( `<trk><name>${escapeXml( track.name )}</name><type>trailweaver:${escapeXml( areaName )}</type><trkseg>${segment}</trkseg></trk>` );
	}

	const body = trackXml.join( '\n' );

	return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Trailweaver" xmlns="http://www.topografix.com/GPX/1/1">\n${body}\n</gpx>`;
};

// Reads the tracks of a GPX text. Gives one entry per track with more than one point: { index, name, areaName, pts }
// where index is the position of the track in the file and name is '' when it has none. Only our own
// "trailweaver:" marker gives an areaName, because other apps use <type> for things like "hiking"
export const parseGpx = ( text ) =>
{
	const doc        = new DOMParser().parseFromString( text, 'text/xml' );
	const trackNodes = doc.querySelectorAll( 'trk' );
	const parsed     = [];

	for( let i = 0; i < trackNodes.length; i++ )
	{
		const trackNode = trackNodes[ i ];
		const pts       = [];

		for( const pointNode of trackNode.querySelectorAll( 'trkpt' ) )
		{
			const timeNode = pointNode.querySelector( 'time' );
			const seconds  = ( timeNode !== null ) ? Math.round( Date.parse( timeNode.textContent ) / 1000 ) : 0;

			pts.push( [ +pointNode.getAttribute( 'lat' ), +pointNode.getAttribute( 'lon' ), seconds ] );
		}

		if( pts.length > 1 )
		{
			const typeNode = trackNode.querySelector( 'type' );
			const typeText = ( typeNode !== null ) ? typeNode.textContent.trim()                       : '';
			const areaName = ( typeText.startsWith( 'trailweaver:' ) === true ) ? typeText.slice( 12 ) : '';
			const nameNode = trackNode.querySelector( 'name' );

			parsed.push( { index: i, name: ( nameNode !== null ) ? nameNode.textContent : '', areaName: areaName, pts: pts } );
		}
	}

	return parsed;
};