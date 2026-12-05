#!/usr/bin/env python3
"""Convert a compressed OpenWrt disk to a self-contained Parallels plain disk."""
import argparse
import gzip
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import xml.etree.ElementTree as ET


def convert(image, output):
    if output.suffix != '.hdd' or os.path.lexists(output):
        raise ValueError('Choose a new .hdd path that does not already exist')
    executable = shutil.which('prl_disk_tool')
    if not executable:
        raise ValueError('Install the Parallels Desktop command-line tools on this Mac')
    with tempfile.TemporaryDirectory(prefix='.openwrt-import-', dir=output.parent) as tmp:
        work = Path(tmp)
        raw, hdd = work/'disk.img', work/output.name
        digest = hashlib.sha256()
        with gzip.open(image, 'rb') as archive, raw.open('xb') as dst:
            while chunk := archive.read(1024*1024):
                digest.update(chunk)
                if chunk.count(0) == len(chunk):
                    dst.seek(len(chunk), 1)
                else:
                    dst.write(chunk)
            dst.truncate()
        # Parallels accepts a raw disk as the --dmg input. Conversion to plain
        # materializes independent sectors with exactly the original capacity.
        subprocess.run([executable, 'create', '--hdd', hdd, '--dmg', raw], check=True, stdout=subprocess.DEVNULL)
        subprocess.run([executable, 'convert', '--plain', '--hdd', hdd], check=True, stdout=subprocess.DEVNULL)
        descriptor = hdd/'DiskDescriptor.xml'
        tree = ET.parse(descriptor)
        images = tree.findall('.//Storage/Image')
        if len(images) != 1 or images[0].findtext('Type') != 'Plain':
            raise ValueError('Parallels did not produce a plain disk')
        name = images[0].findtext('File') or ''
        if Path(name).name != name or not name.endswith('.hds'):
            raise ValueError('Unexpected Parallels disk descriptor')
        sectors = hdd/name
        if sectors.stat().st_size != raw.stat().st_size:
            raise ValueError('Virtual disk size differs from the input image')
        with sectors.open('rb') as f:
            result = hashlib.sha256()
            while chunk := f.read(1024*1024):
                result.update(chunk)
        if digest.digest() != result.digest():
            raise ValueError('Virtual disk content differs from the input image')
        # Publish the active descriptor and the verified disk. Backup descriptors
        # created by the import tool refer to the temporary input disk.
        ready = work/'ready'
        ready.mkdir()
        descriptor.rename(ready/descriptor.name)
        sectors.rename(ready/name)
        if os.path.lexists(output):
            raise FileExistsError(output)
        ready.rename(output)
        print(f'{output}  raw SHA-256 {result.hexdigest()}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('image', type=Path, help='Project combined-efi.img.gz disk image')
    parser.add_argument('output', type=Path, help='New .hdd bundle on this Mac')
    args = parser.parse_args()
    convert(args.image.resolve(strict=True), args.output.absolute())
