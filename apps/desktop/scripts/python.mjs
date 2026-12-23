/** The Python that ships inside the app: a fixed build from astral-sh/python-build-standalone, checked by its hash. */
const TAG = "20261215";
const VERSION = "3.13.18";
const FILE = `cpython-${VERSION}+${TAG}-x86_64-pc-windows-msvc-install_only_stripped.tar.gz`;

export const PYTHON = {
  url: `https://github.com/astral-sh/python-build-standalone/releases/download/${TAG}/${encodeURIComponent(FILE)}`,
  sha256: "8eeb270d51cc9cd544cb6c314719f170b251859b61016ec7915494d016ef5932",
};
