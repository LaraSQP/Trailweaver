// Pure black layer to save battery on OLED screens
// Holding it for a second restores the app, so a stray touch in a pocket does not
// The theme color is switched too, so the status bar goes black where the browser allows it

import { $, toast } from './ui.js';

const HOLD_MS       = 1000;
const COUNTDOWN_SEC = 5;

const themeMeta  = document.querySelector( 'meta[name="theme-color"]' );
const themeColor = themeMeta.content;

let fadeTimer      = null;
let holdTimer      = null;
let countdownTimer = null;

let isRecording = () => false;

// An explanation shows for a while, then fades out so the screen is fully black
function showMessage( text, duration )
{
	const message = $( '#blackMsg' );

	message.textContent = text;

	message.classList.remove( 'gone' );

	clearTimeout( fadeTimer );

	fadeTimer = setTimeout( () => message.classList.add( 'gone' ), duration );
}

function blackOut()
{
	const status = ( isRecording() === true ) ? 'recording your walk' : 'open but not recording';

	showMessage( 'Screen blacked out to save battery.\n\nThe phone is still on.\n\nTrailweaver is ' + status + '.\n\nPress and hold to bring the screen back.', 10000 );

	$( '#blackLayer' ).classList.add( 'show' );

	themeMeta.content = '#000000';
}

function restore()
{
	holdTimer = null;

	clearTimeout( fadeTimer );

	$( '#blackLayer' ).classList.remove( 'show' );

	themeMeta.content = themeColor;
}

// A release before the hold time is up explains what to do
function endHold()
{
	if( holdTimer === null )
	{
		return;
	}

	clearTimeout( holdTimer );

	holdTimer = null;

	showMessage( 'Press and hold to restore', 3000 );
}

export function cancelCountdown()
{
	clearInterval( countdownTimer );

	document.removeEventListener( 'pointerdown', onCountdownTap, true );

	// Do not leave a stale countdown message on screen
	if( countdownTimer !== null )
	{
		countdownTimer = null;

		$( '#toast' ).classList.remove( 'show' );
	}
}

function onCountdownTap()
{
	cancelCountdown();

	toast( 'Blackout canceled' );
}

// Any tap during the countdown cancels it
export function startCountdown()
{
	let seconds = COUNTDOWN_SEC;

	const announce = () => toast( 'Screen goes black in...\n' + seconds + ' seconds\ntap to cancel', 1500 );

	cancelCountdown();
	announce();

	countdownTimer = setInterval( () =>
	{
		seconds -= 1;

		if( seconds > 0 )
		{
			return announce();
		}

		cancelCountdown();
		blackOut();
	}, 1000 );

	document.addEventListener( 'pointerdown', onCountdownTap, true );
}

export function initBlackout( recording )
{
	const layer = $( '#blackLayer' );

	isRecording = recording;

	$( '#blackout' ).onclick = blackOut;

	layer.onpointerdown = ( event ) =>
	{
		if( event.isPrimary === false )
		{
			return;
		}

		clearTimeout( holdTimer );

		holdTimer = setTimeout( restore, HOLD_MS );
	};

	layer.onpointerup     = endHold;
	layer.onpointercancel = endHold;
	layer.onpointerleave  = endHold;

	// Android opens a context menu on a long press
	layer.oncontextmenu = ( event ) => event.preventDefault();
}