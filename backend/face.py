"""Face detection and matching for staff attendance (OpenCV YuNet + SFace, runs on the server)."""
from pathlib import Path

import cv2
import numpy as np

MODELS = Path(__file__).parent / "models"
MATCH_THRESHOLD = 0.363  # cosine similarity recommended for SFace
_detector = None
_recognizer = None


class FaceError(ValueError):
    """The photo cannot be used; the message is shown to the user."""


def _models():
    global _detector, _recognizer
    if _detector is None:
        _detector = cv2.FaceDetectorYN.create(str(MODELS / "yunet.onnx"), "", (320, 320), 0.8, 0.3, 50)
        _recognizer = cv2.FaceRecognizerSF.create(str(MODELS / "sface.onnx"), "")
    return _detector, _recognizer


def embedding(image_bytes: bytes) -> list[float]:
    """128 numbers describing the single face in the photo. Not thread-safe: call from one worker at a time."""
    image = cv2.imdecode(np.frombuffer(image_bytes, np.uint8), cv2.IMREAD_COLOR)
    if image is None:
        raise FaceError("The photo could not be read. Please take it again.")
    height, width = image.shape[:2]
    if max(height, width) > 960:  # phone selfies are large; detection does not need the full size
        scale = 960 / max(height, width)
        image = cv2.resize(image, (int(width * scale), int(height * scale)))
        height, width = image.shape[:2]
    detector, recognizer = _models()
    detector.setInputSize((width, height))
    _, faces = detector.detect(image)
    if faces is None or len(faces) == 0:
        raise FaceError("No face found. Hold the phone at eye level in good light and try again.")
    if len(faces) > 1:
        raise FaceError("More than one face is in the photo. Only you should be in the picture.")
    face = faces[0]
    if face[2] < width * 0.15:
        raise FaceError("Your face is too far away. Bring the phone closer and try again.")
    feature = recognizer.feature(recognizer.alignCrop(image, face))
    return [float(v) for v in feature[0]]


def similarity(a: list[float], b: list[float]) -> float:
    x, y = np.asarray(a, dtype=np.float32), np.asarray(b, dtype=np.float32)
    return float(np.dot(x, y) / (np.linalg.norm(x) * np.linalg.norm(y)))
