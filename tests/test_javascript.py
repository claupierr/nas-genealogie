"""Lance les essais JavaScript (calculs sans page) avec Deno ; ignorés s'il est absent."""

import shutil
import subprocess
import unittest
from pathlib import Path


@unittest.skipUnless(shutil.which("deno"), "Deno absent")
class JavaScript(unittest.TestCase):
    def test_modules(self):
        resultat = subprocess.run(["deno", "test", "--no-lock", "--quiet", str(Path(__file__).parent / "js")], capture_output=True, text=True)
        self.assertEqual(resultat.returncode, 0, resultat.stdout + resultat.stderr)


if __name__ == "__main__":
    unittest.main()
