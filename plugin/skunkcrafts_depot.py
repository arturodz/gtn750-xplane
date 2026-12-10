#!/usr/bin/env python3
"""SkunkCrafts Updater support: the configuration file and the update depots.

    skunkcrafts_depot.py cfg --os windows --version 0.2.0
        Prints skunkcrafts_updater.cfg. plugin/package.sh puts it in the GTN750 folder of each ZIP.

    skunkcrafts_depot.py build --src <unzipped GTN750 folder> --out <depot folder> --os windows
                               --version 0.2.0 [--previous <depot published so far>] [--notes-url URL]
        Turns the GTN750 folder of a release ZIP into a depot: the same files plus the lists the
        updater reads. The Skunkcrafts workflow runs it when a release is published.

Format: the developer guide https://updater.skunkcrafts.com/PUBLISHING.md (part 1).
- skunkcrafts_updater.cfg: key|value lines. module is the depot URL, version is compared as text.
- skunkcrafts_updater_whitelist.txt: path|crc32 (zlib CRC32, unsigned decimal), one per file.
- skunkcrafts_updater_sizeslist.txt: path|bytes.
- skunkcrafts_updater_blacklist.txt: paths the updater DELETES from users' folders. Only files that
  an earlier depot published and this one no longer has, so a removed file does not stay forever.
- changelog.txt: newest version first as a bare line, "- " entries, a blank line between versions.

Windows, macOS and Linux have their own ZIP, so each has its own depot (<base>/windows, <base>/macos,
<base>/linux)
and the cfg inside each ZIP points at its own. Files the plugin or the user write into the
GTN750 folder (settings.txt, panel-key.txt) are never in a depot, so an update leaves them alone:
the updater never deletes a file that is not in the blacklist.
"""

import argparse
import os
import shutil
import sys
import zlib
from pathlib import Path, PurePosixPath

NAME = "GTN 750 Panel"
# raw.githubusercontent.com serves the files of the skunkcrafts branch as they are, over HTTPS.
DEFAULT_BASE_URL = "https://raw.githubusercontent.com/arturodz/gtn750-xplane/skunkcrafts"
OSES = {"windows": "win_x64", "macos": "mac_x64", "linux": "lin_x64"}

CFG = "skunkcrafts_updater.cfg"
WHITELIST = "skunkcrafts_updater_whitelist.txt"
SIZESLIST = "skunkcrafts_updater_sizeslist.txt"
BLACKLIST = "skunkcrafts_updater_blacklist.txt"
CHANGELOG = "changelog.txt"

# Written by the plugin or the user at run time: never published, never deleted.
USER_FILES = {"settings.txt", "panel-key.txt"}


def depot_url(base_url, os_name):
    return f"{base_url.rstrip('/')}/{os_name}"


def make_cfg(version, os_name, base_url=DEFAULT_BASE_URL):
    """The configuration shipped in the ZIP and uploaded to the depot (always the same text)."""
    if not version or "|" in version or version.startswith("v"):
        raise ValueError(f"bad version {version!r}: digits like 0.2.0, without the v")
    return "".join(f"{key}|{value}\n" for key, value in (
        ("name", NAME),
        ("module", depot_url(base_url, os_name)),
        ("version", version),
        ("locked", "false"),
        ("zone", "custom"),
    ))


def is_published(rel):
    """Whether the file at rel (a PurePosixPath relative to GTN750/) belongs in the depot."""
    if any(part.startswith(".") for part in rel.parts):
        return False
    if rel.parts[0] == "skunkcrafts":  # the updater's own sub-folder
        return False
    if len(rel.parts) == 1:
        name = rel.as_posix()
        if name in USER_FILES or name.startswith("skunkcrafts_updater") or name == CHANGELOG:
            return False
        if name.endswith(".log"):
            return False
    return True


def collect(src):
    """Sorted '/'-separated paths of the published files under src."""
    paths = []
    for dirpath, dirnames, filenames in os.walk(src):
        dirnames.sort()
        for name in filenames:
            full = Path(dirpath) / name
            rel = PurePosixPath(full.relative_to(src).as_posix())
            if "|" in rel.as_posix():
                raise ValueError(f"'|' in a file name: {rel}")
            if is_published(rel) and full.is_file() and not full.is_symlink():
                paths.append(rel.as_posix())
    return sorted(paths)


def crc32_of(path):
    crc = 0
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            crc = zlib.crc32(block, crc)
    return crc & 0xFFFFFFFF


def list_paths(text):
    """The paths of a whitelist or sizeslist (path|value) or of a blacklist (path)."""
    return [line.split("|", 1)[0] for line in (l.strip() for l in text.splitlines()) if line]


def read_text(folder, name):
    path = Path(folder) / name if folder else None
    return path.read_text(encoding="utf-8") if path and path.is_file() else ""


def make_blacklist(new_paths, old_whitelist, old_blacklist):
    """Files of the previous depot (or already in its blacklist) that this one no longer has.

    Compared without case too: on Windows and macOS a file renamed only in case is the same file,
    and deleting the old name would delete the new one.
    """
    keep = {p.casefold() for p in new_paths}
    gone = set(list_paths(old_whitelist)) | set(list_paths(old_blacklist))
    return sorted(p for p in gone if p.casefold() not in keep and p not in USER_FILES)


def make_changelog(version, notes_url, old_changelog):
    """This version on top, then the versions already in the previous depot's changelog."""
    entry = f"{version}\n- Release notes: {notes_url}\n" if notes_url else f"{version}\n"
    sections = [s for s in old_changelog.replace("\r\n", "\n").strip().split("\n\n") if s.strip()]
    sections = [s for s in sections if s.splitlines()[0].strip() != version]
    return "\n".join([entry] + [s.strip() + "\n" for s in sections])


def write_lines(path, lines):
    path.write_text("".join(f"{line}\n" for line in lines), encoding="utf-8", newline="\n")


def build(src, out, os_name, version, base_url=DEFAULT_BASE_URL, previous=None, notes_url=None):
    """Writes the depot into out (emptied first). Returns a summary dict."""
    src, out = Path(src), Path(out)
    platform = OSES[os_name]
    if not (src / platform / "GTN750.xpl").is_file():
        raise ValueError(f"{src} is not a {os_name} GTN750 folder: no {platform}/GTN750.xpl")
    cfg = make_cfg(version, os_name, base_url)
    shipped = read_text(src, CFG)
    if shipped and shipped.replace("\r\n", "\n") != cfg:
        raise ValueError(f"The {CFG} in the ZIP differs from the depot's:\n{shipped}\n---\n{cfg}")
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    paths = collect(src)
    whitelist, sizes = [], []
    for rel in paths:
        target = out / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src / rel, target)
        whitelist.append(f"{rel}|{crc32_of(target)}")
        sizes.append(f"{rel}|{target.stat().st_size}")
    blacklist = make_blacklist(paths, read_text(previous, WHITELIST), read_text(previous, BLACKLIST))
    write_lines(out / WHITELIST, whitelist)
    write_lines(out / SIZESLIST, sizes)
    write_lines(out / BLACKLIST, blacklist)
    (out / CHANGELOG).write_text(make_changelog(version, notes_url, read_text(previous, CHANGELOG)),
                                 encoding="utf-8", newline="\n")
    (out / CFG).write_text(cfg, encoding="utf-8", newline="\n")
    return {"files": len(paths), "bytes": sum(int(s.rsplit("|", 1)[1]) for s in sizes),
            "deleted": blacklist}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    sub = parser.add_subparsers(dest="command", required=True)
    for command in ("cfg", "build"):
        p = sub.add_parser(command)
        p.add_argument("--os", required=True, choices=sorted(OSES))
        p.add_argument("--version", required=True, help="0.2.0, without the v")
        p.add_argument("--base-url", default=os.environ.get("SKUNKCRAFTS_BASE_URL") or DEFAULT_BASE_URL)
        if command == "build":
            p.add_argument("--src", required=True, help="the GTN750 folder of the release ZIP")
            p.add_argument("--out", required=True)
            p.add_argument("--previous", help="the depot published so far, for the blacklist and changelog")
            p.add_argument("--notes-url", help="the release page, linked from changelog.txt")
    args = parser.parse_args(argv)
    if args.command == "cfg":
        sys.stdout.write(make_cfg(args.version, args.os, args.base_url))
        return 0
    summary = build(args.src, args.out, args.os, args.version, args.base_url, args.previous, args.notes_url)
    print(f"{args.os} {args.version}: {summary['files']} files, {summary['bytes'] / 1e6:.1f} MB, "
          f"{len(summary['deleted'])} to delete")
    for path in summary["deleted"]:
        print(f"  delete: {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
