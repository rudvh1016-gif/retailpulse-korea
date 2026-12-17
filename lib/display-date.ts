/** Use slashes only in visible dates. Keep ISO values for keys, URLs and dateTime. */
export function displayDate(value:string) {
 return value.replaceAll('-', '/');
}
