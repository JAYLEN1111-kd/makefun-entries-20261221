"""Fastest run-length encoder.

Input : the single /input/<id>.in file, one line of 1..900000 lowercase
        letters terminated by LF.
Output: /output/<id>.out, each maximal run as letter + decimal count
        (count 1 included), e.g. aaabbc -> a3b2c1.

Two engines, chosen by the average run length estimated from a sample:
  * long runs  -> re.findall of a+|b+|...|z+ (the regex engine scans in C
    and returns whole runs; a backreference pattern like (.)\\1* is far
    slower, and groupby/naive indexing lose on long runs too)
  * short runs -> a single Python pass over the bytes appending into a
    bytearray (per-run regex match objects cost more than they save when
    runs are short; measured crossover is an average run length of ~15)
Count strings are precomputed once for counts < 1000.
"""
import os

_CNT = [str(i).encode() for i in range(1000)]


def _encode_short(data):
    cnt_tab = _CNT
    out = bytearray()
    ap = out.append
    ex = out.extend
    prev = -1
    cnt = 0
    for c in data:
        if c == prev:
            cnt += 1
        else:
            if cnt:
                ap(prev)
                if cnt < 10:
                    ap(48 + cnt)
                elif cnt < 1000:
                    ex(cnt_tab[cnt])
                else:
                    ex(str(cnt).encode())
            prev = c
            cnt = 1
    if cnt:
        ap(prev)
        if cnt < 10:
            ap(48 + cnt)
        elif cnt < 1000:
            ex(cnt_tab[cnt])
        else:
            ex(str(cnt).encode())
    return bytes(out)


def _encode_long(data):
    import re

    cnt_tab = _CNT
    runs = re.findall(
        rb"a+|b+|c+|d+|e+|f+|g+|h+|i+|j+|k+|l+|m+|n+|o+|p+|q+|r+|s+|t+|u+|v+|w+|x+|y+|z+",
        data,
    )
    return b"".join(
        c[:1] + (cnt_tab[len(c)] if len(c) < 1000 else str(len(c)).encode())
        for c in runs
    )


def encode(data):
    n = len(data)
    if n == 0:
        return b""
    if n < 20000:
        # Importing re would cost more than the scan saves.
        return _encode_short(data)
    # Estimate average run length from three samples (start/middle/end, so a
    # long-run head with an alternating tail, or vice versa, is not
    # misjudged): count transitions within each sample.
    transitions = 0
    sampled = 0
    for start in (0, n // 2 - 2048, n - 4096):
        prev = -1
        for c in data[start : start + 4096]:
            if c != prev:
                transitions += 1
                prev = c
        sampled += 4096
    if transitions and sampled / transitions >= 16:
        return _encode_long(data)
    return _encode_short(data)


def main():
    name = None
    for entry in os.listdir("/input"):
        if entry.endswith(".in"):
            name = entry
            break
    with open("/input/" + name, "rb") as f:
        data = f.read()
    if data.endswith(b"\n"):
        data = data[:-1]
        if data.endswith(b"\r"):
            data = data[:-1]
    os.makedirs("/output", exist_ok=True)
    with open("/output/" + name[:-3] + ".out", "wb") as f:
        f.write(encode(data))


if __name__ == "__main__":
    main()
