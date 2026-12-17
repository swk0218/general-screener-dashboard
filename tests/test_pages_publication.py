"""Verify the exact Pages readback check with local, synthetic files."""

import runpy
import tempfile
import unittest
from pathlib import Path

CHECK = runpy.run_path('scripts/verify-pages-publication.py')


class PagesPublicationTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.directory = Path(temp.name)
        self.assets = CHECK['REQUIRED'] + ('data/radar-news.enc.json',)
        for name in self.assets:
            path = self.directory / name
            path.parent.mkdir(exist_ok=True)
            path.write_bytes(f'TEST_ONLY {name}'.encode())
        self.clock = 0

    def verify(self, fetch, timeout=12):
        def sleep(seconds):
            self.clock += seconds

        return CHECK['verify'](self.directory, fetch, now=lambda: self.clock,
                               sleep=sleep, timeout=timeout)

    def test_transient_and_stale_reads_retry_then_confirm_all_assets(self):
        def fetch(name, probe, limit, timeout):
            self.assertGreater(timeout, 0)
            value = (self.directory / name).read_bytes()
            self.assertEqual(limit, len(value) + 1)
            if probe == 1 and name.endswith('radar-news.enc.json'):
                raise OSError('TEST_ONLY unavailable')
            if probe < 3 and name.endswith('payload.enc.json'):
                return b'x' * len(value)
            return value

        self.assertEqual(self.verify(fetch), self.assets)
        self.assertEqual(self.clock, 10)

    def test_serving_a_different_news_edition_is_not_a_successful_deployment(self):
        def fetch(name, *_):
            return b'different' if name == 'data/radar-news.enc.json' else (self.directory / name).read_bytes()

        with self.assertRaisesRegex(TimeoutError, 'data/radar-news.enc.json'):
            self.verify(fetch)

    def test_missing_required_file_prevents_any_live_check(self):
        (self.directory / 'data/payload.enc.json').unlink()
        with self.assertRaises(FileNotFoundError):
            self.verify(lambda *_: self.fail('Unexpected live request'))
