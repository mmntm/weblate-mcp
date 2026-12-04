// A request can succeed and still not carry Weblate's answer. These checks keep
// such a list response from reading as an empty result.

/** The rows of a paginated answer. */
export function resultsOf<T>(data: unknown): T[] {
  const results = (data as { results?: unknown })?.results;
  if (!Array.isArray(results)) {
    throw new Error(
      'Weblate answered without a result list. Check WEBLATE_API_URL.',
    );
  }
  return results;
}

/** The rows of an answer that is a bare list. */
export function bareListOf<T>(data: unknown): T[] {
  if (!Array.isArray(data)) {
    throw new Error(
      'Weblate answered without a result list. Check WEBLATE_API_URL.',
    );
  }
  return data;
}
