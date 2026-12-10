export interface PlayerFilters {
	owingOnly: boolean;
	query: string;
}

const OWING_PARAM = "owing";
const OWING_ON = "1";
const QUERY_PARAM = "q";

// Reads the filters from a location.search string. Unknown params are ignored.
export function parsePlayerFilters(search: string): PlayerFilters {
	const params = new URLSearchParams(search);
	return {
		owingOnly: params.get(OWING_PARAM) === OWING_ON,
		query: (params.get(QUERY_PARAM) ?? "").trim(),
	};
}

// Builds a location.search string ("" when no filter is active, otherwise starting with "?").
export function buildPlayerFiltersSearch(filters: PlayerFilters): string {
	const params = new URLSearchParams();
	if (filters.owingOnly) params.set(OWING_PARAM, OWING_ON);
	const query = filters.query.trim();
	if (query !== "") params.set(QUERY_PARAM, query);
	const text = params.toString();
	return text === "" ? "" : `?${text}`;
}
