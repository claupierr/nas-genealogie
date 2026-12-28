"""Lance les essais JavaScript (calculs sans page) avec Deno ; ignorés s'il est absent."""

import shutil
import subprocess
import unittest
from pathlib import Path

PAGE = Path(__file__).resolve().parent.parent / "page"  # ses réglages et ses paquets figés


@unittest.skipUnless(shutil.which("deno"), "Deno absent")
class JavaScript(unittest.TestCase):
    def test_modules(self):
        resultat = subprocess.run(["deno", "test", "--frozen", "--quiet", "../tests/js"], cwd=PAGE, capture_output=True, text=True)
        self.assertEqual(resultat.returncode, 0, resultat.stdout + resultat.stderr)


if __name__ == "__main__":
    unittest.main()
