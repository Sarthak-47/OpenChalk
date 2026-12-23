/** The browser itself decides which sites may be read (CORS), so many links fail. */
export async function fetchLink(url: string, init: RequestInit): Promise<Response> {
  const { headers: _unused, ...rest } = init;
  return fetch(url, { ...rest, credentials: "omit", referrerPolicy: "no-referrer" }).catch((e: Error) => {
    if (e.name === "AbortError" || e.name === "TimeoutError") throw e;
    throw new Error("That site does not let other websites read it. Save the page as a PDF and add the file, or paste the text.");
  });
}
