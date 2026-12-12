// Synthetic walks for trying the app out

// 7 walks along one loose route near origin ( [ lat, lng ] ) - each wobbles randomly around it, like a person wandering
// now is the current time in milliseconds - the walks are dated one to seven days before it
export const makeDemoTracks = ( origin, areaId, now ) =>
{
	const degPerMeterLat = 1 / 110540;
	const degPerMeterLng = 1 / ( 111320 * Math.cos( ( origin[ 0 ] * Math.PI ) / 180 ) );
	const route =
		[
			[ -300, -200 ],
			[ -100, -50 ],
			[ 80, 40 ],
			[ 250, 220 ],
			[ 400, 150 ],
		];

	const demoTracks = [];

	for( let walkIndex = 0; walkIndex < 7; walkIndex++ )
	{
		const pts = [];
		let drift = [ 0, 0 ];
		let time  = Math.round( now / 1000 ) - 86400 * ( 7 - walkIndex );

		for( let i = 1; i < route.length; i++ )
		{
			const legStart = route[ i - 1 ];
			const legEnd   = route[ i ];
			const samples  = Math.round( Math.hypot( legEnd[ 0 ] - legStart[ 0 ], legEnd[ 1 ] - legStart[ 1 ] ) / 5 );

			for( let sample = 0; sample < samples; sample++ )
			{
				drift =
					[
						drift[ 0 ] * 0.93 + ( Math.random() - 0.5 ) * 9,
						drift[ 1 ] * 0.93 + ( Math.random() - 0.5 ) * 9,
					];

				const x = legStart[ 0 ] + ( ( legEnd[ 0 ] - legStart[ 0 ] ) * sample ) / samples + drift[ 0 ];
				const y = legStart[ 1 ] + ( ( legEnd[ 1 ] - legStart[ 1 ] ) * sample ) / samples + drift[ 1 ];

				time += 4;

				pts.push( [ +( origin[ 0 ] + y * degPerMeterLat ).toFixed( 6 ), +( origin[ 1 ] + x * degPerMeterLng ).toFixed( 6 ), time ] );
			}
		}

		demoTracks.push
			(
				{
					area    : areaId,
					updated : now,
					id      : now + walkIndex,
					name    : 'Demo walk ' + ( walkIndex + 1 ),
					start   : pts[ 0 ][ 2 ],
					visible : true,
					pts     : pts,
				}
			);
	}

	return demoTracks;
};