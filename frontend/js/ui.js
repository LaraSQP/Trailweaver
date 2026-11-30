// Small helpers for the page itself

export const $ = ( selector ) => document.querySelector( selector );

// duration (ms) is longer for messages that need action, such as a full storage
export function toast( message, duration = 2600 )
{
	const box = $( '#toast' );

	box.textContent = message;

	box.classList.add( 'show' );

	clearTimeout( toast.hideTimer );

	toast.hideTimer = setTimeout( () => box.classList.remove( 'show' ), duration );
}