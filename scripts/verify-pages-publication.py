"""Check that public Pages is serving the exact deployed dashboard edition."""

import argparse
import hashlib
import http.client
import time
import urllib.parse
import urllib.request
from pathlib import Path

SITE = 'https://swk0218.github.io/general-screener-dashboard/'
REQUIRED = ('index.html', 'data/payload.enc.json', 'data/radar-observation.json')
OPTIONAL = ('data/radar-news.enc.json', 'data/market-radar.enc.json',
            'data/radar-seasonality.enc.json')


def verify(directory, fetch, *, now=time.monotonic, sleep=time.sleep, timeout=90):
    names = REQUIRED + tuple(name for name in OPTIONAL if (directory / name).is_file())
    expected = {}
    for name in names:
        content = (directory / name).read_bytes()
        if not content:
            raise ValueError(f'Empty Pages artifact file {name}')
        expected[name] = (len(content), hashlib.sha256(content).digest())
    deadline = now() + timeout
    probe = 0
    failed = list(names)
    while now() < deadline:
        failed = []
        probe += 1
        for name, (size, digest) in expected.items():
            remaining = deadline - now()
            if remaining <= 0:
                failed.append(name)
                continue
            try:
                body = fetch(name, probe, size + 1, min(8, remaining))
            except (OSError, http.client.HTTPException):
                failed.append(name)
                continue
            if len(body) != size or hashlib.sha256(body).digest() != digest:
                failed.append(name)
        if not failed:
            return names
        if now() < deadline:
            sleep(min(5, deadline - now()))
    raise TimeoutError('Pages files did not match the deployment artifact: ' + ', '.join(failed))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path)
    parser.add_argument('--release', required=True)
    args = parser.parse_args()

    def fetch(name, probe, limit, timeout):
        query = urllib.parse.urlencode({'publication': args.release, 'probe': probe})
        url = SITE + name + '?' + query
        request = urllib.request.Request(url, headers={'Cache-Control': 'no-cache'})
        with urllib.request.urlopen(request, timeout=timeout) as response:
            if response.geturl() != url:
                raise OSError('Unexpected Pages redirect')
            return response.read(limit)

    try:
        names = verify(args.directory, fetch)
    except (ValueError, OSError) as error:
        parser.exit(1, f'::error title=Dashboard Pages verification::{error}\n')
    print('Verified live Pages files against the deployment artifact: ' + ', '.join(names))


if __name__ == '__main__':
    main()
