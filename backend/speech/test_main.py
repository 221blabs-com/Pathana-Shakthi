import tempfile
import unittest
from pathlib import Path

from voices import VOICES, pick_voice, voice_path


class VoiceChoice(unittest.TestCase):
    def test_gender_and_fallback(self):
        installed = list(VOICES)
        self.assertEqual(pick_voice(installed, "te", "male"), "te_IN-venkatesh-medium")
        self.assertEqual(pick_voice(installed, "en", "female"), "en_US-ljspeech-medium")
        # Only a male Hindi voice exists: it is used for both.
        self.assertEqual(pick_voice(installed, "hi", "female"), "hi_IN-rohan-medium")
        self.assertIsNone(pick_voice([], "hi", "female"))

    def test_repository_paths(self):
        self.assertEqual(voice_path("te_IN-venkatesh-medium"),
                         "te/te_IN/venkatesh/medium/te_IN-venkatesh-medium")

    def test_unchecked_licence_is_opt_in(self):
        self.assertTrue(VOICES["hi_IN-rohan-medium"]["optional"])


try:
    from fastapi import HTTPException

    import main
except ImportError:
    main = None


@unittest.skipIf(main is None, "fastapi is not installed")
class Requests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.old = main.MODELS_DIR
        main.MODELS_DIR = Path(self.folder.name)

    def tearDown(self):
        main.MODELS_DIR = self.old
        self.folder.cleanup()

    def status(self, call):
        with self.assertRaises(HTTPException) as caught:
            call()
        return caught.exception.status_code

    def test_missing_models_and_bad_input(self):
        self.assertEqual(main.health()["listening"], [])
        self.assertEqual(self.status(lambda: main.transcribe(main.Listen(audioBase64="aGk=", language="ta"))), 400)
        self.assertEqual(self.status(lambda: main.transcribe(main.Listen(audioBase64="aGk=", language="te"))), 503)
        self.assertEqual(self.status(lambda: main.synthesize(main.Speak(text="hi", language="en"))), 503)


if __name__ == "__main__":
    unittest.main()
