// Track sizes page: every track with the storage it takes, sortable by size, date or area
// It is a full-screen dialog rather than a separate HTML page, because leaving index.html would stop a recording
// The back button, Escape or the Android back button closes it

import { formatBytes, fullDate, trackLabel } from './format.js';
import { state } from './state.js';
import { trackSize } from './storage.js';

// Each sort key with the direction it starts in and the words for both directions
const SORTS =
{
	size : { label: 'Size', descending: true, words: [ 'smallest first', 'largest first' ] },
	date : { label: 'Date', descending: true, words: [ 'oldest first', 'newest first' ] },
	area : { label: 'Area', descending: false, words: [ 'A to Z', 'Z to A' ] },
};

// Kept while the app is open, so reopening the page shows the last order
const sortBy = { key: 'size', descending: true };

const sizesDialog = document.createElement( 'dialog' );

sizesDialog.className = 'sizesDlg';

document.body.appendChild( sizesDialog );

const areaNameOf = ( track ) =>
{
	const owner = state.areas.find( ( area ) => ( area.id === track.area ) );

	return ( owner !== undefined ) ? owner.name : '';
};

const startOf = ( track ) => ( ( Number.isFinite( track.start ) === true ) ? track.start : 0 );

// Ascending order for one key
const compareBy = ( key, first, second ) =>
{
	if( key === 'size' )
	{
		return first.size - second.size;
	}

	if( key === 'date' )
	{
		return startOf( first.track ) - startOf( second.track );
	}

	return first.area.localeCompare( second.area );
};

// Order for rows that tie on the chosen key: newest first, then largest first, whatever the direction
const tieBreak = ( first, second ) => ( startOf( second.track ) - startOf( first.track ) ) || ( second.size - first.size );

const sortRows = ( rowList ) =>
{
	const direction = ( sortBy.descending === true ) ? -1 : 1;

	return rowList.slice().sort( ( first, second ) => ( direction * compareBy( sortBy.key, first, second ) ) || tieBreak( first, second ) );
};

const sortButton = ( key ) =>
{
	const sort     = SORTS[ key ];
	const button   = document.createElement( 'button' );
	const isActive = ( sortBy.key === key );
	const words    = sort.words[ ( isActive === true ) ? Number( sortBy.descending ) : Number( sort.descending ) ];

	button.className   = 'sm' + ( ( isActive === true ) ? ' active'                                     : '' );
	button.textContent = sort.label + ( ( isActive === true ) ? ( ( sortBy.descending === true ) ? ' ↓' : ' ↑' ) : '' );
	button.title       = 'Sort by ' + sort.label.toLowerCase() + ', ' + words;

	button.setAttribute( 'aria-label', button.title );
	button.setAttribute( 'aria-pressed', String( isActive ) );

	// The active key flips direction - another key starts in its own direction
	button.onclick = () =>
	{
		if( isActive === true )
		{
			sortBy.descending = ( sortBy.descending === false );
		}
		else
		{
			sortBy.key        = key;
			sortBy.descending = sort.descending;
		}

		render();
	};

	return button;
};

const trackRow = ( row ) =>
{
	const element     = document.createElement( 'div' );
	element.className = 'sizesRow';

	const info     = document.createElement( 'div' );
	info.className = 'sizesInfo';

	const name       = document.createElement( 'div' );
	name.className   = 'track-name';
	name.textContent = trackLabel( row.track );

	const details       = document.createElement( 'div' );
	details.className   = 'track-date';
	details.textContent = [ fullDate( row.track ), 'area: ' + row.area, row.track.pts.length + ' pts' ].filter( ( part ) => ( part !== '' ) ).join( '\n' );

	const size       = document.createElement( 'div' );
	size.className   = 'sizesSize';
	size.textContent = formatBytes( row.size );

	info.append( name, details );
	element.append( info, size );

	return element;
};

// Sizes are measured when the page opens - rows keeps them so sorting does not measure again
let rows = [];

function render()
{
	const head     = document.createElement( 'div' );
	head.className = 'sizesHead';

	const back     = document.createElement( 'button' );
	back.className = 'sm';
	back.title     = 'Back';
	back.onclick   = () => sizesDialog.close();

	back.setAttribute( 'aria-label', 'Back' );
	back.innerHTML = '<span class="codicon codicon-arrow-left ico ic-toggle"></span>';

	const title       = document.createElement( 'b' );
	title.textContent = 'Track sizes';

	head.append( back, title );

	const total       = document.createElement( 'p' );
	total.className   = 'hint';
	total.textContent = rows.length + ( ( rows.length === 1 ) ? ' track' : ' tracks' ) + ' · ' + formatBytes( rows.reduce( ( sum, row ) => sum + row.size, 0 ) );

	const sortBar     = document.createElement( 'div' );
	sortBar.className = 'row sizesSort';

	sortBar.append( sortButton( 'size' ), sortButton( 'date' ), sortButton( 'area' ) );

	const list     = document.createElement( 'div' );
	list.className = 'sizesList';

	if( rows.length === 0 )
	{
		list.innerHTML = '<p class="hint">No tracks yet.</p>';
	}
	else
	{
		list.append( ...sortRows( rows ).map( trackRow ) );
	}

	sizesDialog.replaceChildren( head, total, sortBar, list );
}

export const openSizes = () =>
{
	rows = state.tracks.map( ( track ) => ( { track: track, size: trackSize( track ), area: areaNameOf( track ) } ) );

	render();
	sizesDialog.showModal();
};
