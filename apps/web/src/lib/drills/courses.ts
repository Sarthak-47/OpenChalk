/** Which courses a subject's own name points to. */
const NAMES: [string, RegExp][] = [
  ["Operating systems", /operating sys|\bos\b/i],
  ["Computer networks", /network(?!s? (theor|analys))|\bcn\b|data comm/i],
  ["Databases", /data ?base|\bdbms\b|\brdbms\b|\bsql\b/i],
  ["Data structures and algorithms", /data struct|algorithm|\bdsa?\b|\bdaa\b/i],
  ["Computer organisation", /comput\w* (organi|architect)|microprocess|\bcoa?\b|\bcao\b/i],
  ["Digital logic", /digital|logic (design|circuit)|\bdld\b|\bstld\b|switching theory/i],
  ["Machine learning", /machine learn|deep learn|neural net|data (science|mining)|artificial intel|\bml\b|\bai\b|\baiml\b/i],
  ["Engineering maths", /math|probabilit|statistic|linear algebra|numerical (meth|anal)|random process/i],
  ["Electrical circuits", /circuit|electrical|electronic|network (theor|analys)|\bbee+\b/i],
];
export function coursesFor(subject: string): string[] {
  return NAMES.filter(([, re]) => re.test(subject)).map(([c]) => c);
}
