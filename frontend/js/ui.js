// Small helpers for the page itself

export const $ = ( selector ) => document.querySelector( selector );

export function toast( message )
{
	const box = $( '#toast' );

	box.textContent = message;

	box.classList.add( 'show' );
	
	clearTimeout( toast.hideTimer );

	toast.hideTimer = setTimeout( () => box.classList.remove( 'show' ), 2600 );
}