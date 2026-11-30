import numpy as np
import pytest

from armario_processor.colors import ciede2000, extract_colors, srgb_to_lab


def rgba_image(fg, bg=(255, 255, 255), stripes=None, size=200):
    """Opaque square of color fg on a transparent background; optional 10 px horizontal stripes."""
    a = np.zeros((size, size, 4), np.uint8)
    a[..., :3] = bg
    a[50:150, 50:150, :3] = fg
    a[50:150, 50:150, 3] = 255
    if stripes:
        rows = [y for y in range(50, 150) if (y // 10) % 2 == 0]
        a[rows, 50:150, :3] = stripes
    return a


def test_lab_reference_values():
    lab = srgb_to_lab(np.array([[255, 255, 255], [0, 0, 0], [255, 0, 0]]))
    np.testing.assert_allclose(lab[0], [100, 0, 0], atol=0.05)
    np.testing.assert_allclose(lab[1], [0, 0, 0], atol=0.05)
    np.testing.assert_allclose(lab[2], [53.24, 80.09, 67.20], atol=0.05)


@pytest.mark.parametrize("lab1, lab2, expected", [  # Sharma et al. 2005 test data
    ((50, 2.6772, -79.7751), (50, 0, -82.7485), 2.0425),
    ((50, 2.5, 0), (73, 25, -18), 27.1492),
    ((2.0776, 0.0795, -1.1350), (0.9033, -0.0636, -0.5514), 0.9082),
])
def test_ciede2000_reference(lab1, lab2, expected):
    assert ciede2000(np.array([lab1]), np.array([lab2]))[0, 0] == pytest.approx(expected, abs=1e-3)


@pytest.mark.parametrize("rgb, name", [
    ((30, 42, 70), "navy"), ((200, 40, 40), "red"), ((250, 250, 248), "white"),
    ((107, 68, 35), "brown"), ((60, 95, 140), "denim"), ((240, 200, 75), "yellow"),
])
def test_solid_color_maps_to_palette(rgb, name):
    colors = extract_colors(rgba_image(rgb, bg=(0, 255, 0)))
    assert colors[0]["name"] == name
    assert colors[0]["share"] > 0.9


def test_background_pixels_are_ignored():
    # bright green background must not show up: only alpha=255 pixels count
    names = [c["name"] for c in extract_colors(rgba_image((30, 42, 70), bg=(0, 255, 0)))]
    assert "green" not in names


def test_two_color_stripes():
    colors = extract_colors(rgba_image((250, 250, 248), stripes=(200, 40, 40)))
    assert {c["name"] for c in colors} == {"white", "red"}
    assert all(c["hex"].startswith("#") and isinstance(c["neutral"], bool) for c in colors)
    red = next(c for c in colors if c["name"] == "red")
    assert red["neutral"] is False


@pytest.mark.parametrize("rgb, name", [
    ((214, 214, 210), "white"),  # white shirt in soft shade (L~85) must not read as light grey
    ((48, 48, 50), "black"),  # black leather photographed with ambient light (L~20)
    ((128, 128, 128), "grey"),  # a real mid grey stays grey
])
def test_photographed_extremes(rgb, name):
    assert extract_colors(rgba_image(rgb, bg=(0, 255, 0)))[0]["name"] == name


def test_small_saturated_accent_is_kept():
    # white sneaker with thin blue stripes (~5% of the item)
    a = rgba_image((240, 240, 236))
    a[60:65, 50:150, :3] = (40, 70, 200)
    names = [c["name"] for c in extract_colors(a)]
    assert names[0] == "white" and any(n in ("blue", "navy") for n in names[1:])


def test_no_accent_on_plain_neutral():
    assert [c["name"] for c in extract_colors(rgba_image((30, 30, 32)))] == ["black"]
