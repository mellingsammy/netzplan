#!/usr/bin/env python3
"""Fragt ein Gerät per mDNS (Bonjour/Avahi) nach seinem Namen.
Aufruf: python3 mdns_name.py 192.168.1.43   → gibt z. B. "Galaxy-S25" aus (oder nichts).
Funktioniert mit den meisten Handys, Apple-Geräten, Druckern, Linux/Home Assistant usw.
"""
import random
import socket
import struct
import sys


def query(ip):
    name = ".".join(reversed(ip.split("."))) + ".in-addr.arpa"
    qid = random.randint(0, 0xFFFF)
    pkt = struct.pack(">HHHHHH", qid, 0, 1, 0, 0, 0)
    for part in name.split("."):
        pkt += bytes([len(part)]) + part.encode()
    pkt += b"\x00" + struct.pack(">HH", 12, 0x8001)  # PTR, IN, „unicast response“ erwünscht
    return pkt


def read_name(buf, pos, depth=0):
    labels = []
    while True:
        if depth > 20 or pos >= len(buf):
            return None, pos
        ln = buf[pos]
        if ln == 0:
            return ".".join(labels), pos + 1
        if ln & 0xC0 == 0xC0:  # Komprimierung
            ptr = ((ln & 0x3F) << 8) | buf[pos + 1]
            rest, _ = read_name(buf, ptr, depth + 1)
            if rest:
                labels.append(rest)
            return ".".join(labels), pos + 2
        labels.append(buf[pos + 1:pos + 1 + ln].decode("utf-8", "replace"))
        pos += 1 + ln


def parse(buf):
    if len(buf) < 12:
        return None
    _, flags, qd, an, ns, ar = struct.unpack(">HHHHHH", buf[:12])
    if not flags & 0x8000:
        return None
    pos = 12
    for _ in range(qd):
        _, pos = read_name(buf, pos)
        pos += 4
    for _ in range(an + ns + ar):
        _, pos = read_name(buf, pos)
        if pos + 10 > len(buf):
            return None
        typ, _, _, rdlen = struct.unpack(">HHIH", buf[pos:pos + 10])
        pos += 10
        if typ == 12:  # PTR
            target, _ = read_name(buf, pos)
            if target:
                return target
        pos += rdlen
    return None


def main():
    if len(sys.argv) < 2:
        return
    ip = sys.argv[1]
    pkt = query(ip)
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    s.settimeout(1.2)
    try:
        s.sendto(pkt, (ip, 5353))              # direkt ans Gerät
        s.sendto(pkt, ("224.0.0.251", 5353))   # und per Multicast
        for _ in range(4):
            buf, _ = s.recvfrom(4096)
            n = parse(buf)
            if n:
                n = n.rstrip(".")
                for suffix in (".local",):
                    if n.endswith(suffix):
                        n = n[: -len(suffix)]
                print(n)
                return
    except (OSError, socket.timeout):
        pass


if __name__ == "__main__":
    main()
