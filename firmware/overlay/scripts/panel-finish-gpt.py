#!/usr/bin/env python3
"""Finish both GPT copies on a padded panel EFI disk before compression."""
import os
from pathlib import Path
import stat
import struct
import sys
import uuid
import zlib

SECTOR = 512
ESP = uuid.UUID('c12a7328-f81f-11d2-ba4b-00a0c93ec93b').bytes_le
LINUX_DATA = uuid.UUID('0fc63daf-8483-4772-8e79-3d69d8477de4').bytes_le


def check(condition, message):
    if not condition:
        raise ValueError(message)


def finish(path):
    check(stat.S_ISREG(path.lstat().st_mode), 'Expected a regular image file')
    size = path.stat().st_size
    check(size % SECTOR == 0, 'Partial sector at the end of the image')
    last = size // SECTOR - 1
    with path.open('r+b') as disk:
        mbr = bytearray(disk.read(SECTOR))
        primary = bytearray(disk.read(SECTOR))
        check(mbr[-2:] == b'\x55\xaa' and primary[:8] == b'EFI PART', 'Missing MBR or GPT')
        protective = [i for i in range(446, 510, 16) if mbr[i + 4] == 0xee]
        check(len(protective) == 1, 'Missing protective MBR entry')
        header_len, expected_crc = struct.unpack_from('<II', primary, 12)
        check(92 <= header_len <= SECTOR, 'Bad GPT header size')
        struct.pack_into('<I', primary, 16, 0)
        check(zlib.crc32(primary[:header_len]) == expected_crc, 'Bad primary header CRC')
        table, count, width, table_crc = struct.unpack_from('<QIII', primary, 72)
        check(2 <= table and 1 <= count <= 4096 and 128 <= width <= 4096, 'Invalid GPT geometry')
        disk.seek(table * SECTOR)
        entries = bytearray(disk.read(count * width))
        check(len(entries) == count * width and zlib.crc32(entries) == table_crc, 'Bad partition array CRC')
        sectors = (len(entries) + SECTOR - 1) // SECTOR
        backup_table = last - sectors
        ranges = []
        for pos in range(0, len(entries), width):
            if not any(entries[pos:pos + 16]):
                continue
            start, end = struct.unpack_from('<QQ', entries, pos + 32)
            check(table + sectors <= start <= end < backup_table, 'Backup GPT would overlap a partition')
            ranges.append((start, end))
        ranges.sort()
        check(all(a[1] < b[0] for a, b in zip(ranges, ranges[1:])), 'Overlapping partitions')
        check(entries[:16] in (ESP, LINUX_DATA), 'Unknown boot volume type')
        disk.seek(struct.unpack_from('<Q', entries, 32)[0] * SECTOR)
        boot = disk.read(SECTOR)
        check(boot[-2:] == b'\x55\xaa' and (boot[54:57] == b'FAT' or boot[82:85] == b'FAT'),
              'Expected a FAT boot volume in partition 1')
        entries[:16] = ESP
        struct.pack_into('<Q', primary, 48, backup_table - 1)
        struct.pack_into('<I', primary, 88, zlib.crc32(entries))

        def write_copy(header_lba, alternate_lba, array_lba):
            header = primary.copy()
            struct.pack_into('<QQ', header, 24, header_lba, alternate_lba)
            struct.pack_into('<Q', header, 72, array_lba)
            struct.pack_into('<I', header, 16, zlib.crc32(header[:header_len]))
            disk.seek(array_lba * SECTOR)
            disk.write(entries)
            disk.seek(header_lba * SECTOR)
            disk.write(header)

        write_copy(last, 1, backup_table)
        write_copy(1, last, table)
        struct.pack_into('<I', mbr, protective[0] + 12, min(last, 0xffffffff))
        disk.seek(0)
        disk.write(mbr)
        disk.flush()
        os.fsync(disk.fileno())


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit('Usage: panel-finish-gpt.py RAW_IMAGE')
    finish(Path(sys.argv[1]))
