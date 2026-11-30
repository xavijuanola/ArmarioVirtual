"""Label sets. Keys MUST match app/src/taxonomy.ts (checked by tests/test_taxonomy.py)."""

# subcategory -> (zero-shot description, formality prior 1..5, warmth prior 1..5)
SUBCATEGORIES: dict[str, dict[str, tuple[str, int, int]]] = {
    "top": {
        "t-shirt": ("a plain t-shirt", 2, 1),
        "graphic tee": ("a t-shirt with a large graphic print or logo", 1, 1),
        "shirt": ("a button-up shirt", 4, 2),
        "polo": ("a polo shirt", 3, 1),
        "tank top": ("a sleeveless tank top", 1, 1),
        "sports top": ("an athletic sports jersey top", 1, 1),
    },
    "bottom": {
        "jeans": ("a pair of jeans", 2, 3),
        "chinos": ("a pair of chino trousers", 3, 2),
        "dress pants": ("a pair of formal dress trousers", 5, 2),
        "shorts": ("a pair of casual shorts", 1, 1),
        "sweatpants": ("a pair of sweatpants joggers", 1, 2),
        "athletic shorts": ("a pair of athletic running shorts", 1, 1),
        "skirt": ("a skirt", 3, 2),
    },
    "outerwear": {
        "blazer": ("a blazer suit jacket", 4, 3),
        "coat": ("a long wool overcoat", 4, 5),
        "parka": ("a padded parka jacket with a hood", 2, 5),
        "denim jacket": ("a denim jacket", 2, 3),
        "bomber jacket": ("a bomber jacket", 2, 3),
        "leather jacket": ("a leather jacket", 3, 3),
        "windbreaker": ("a lightweight windbreaker jacket", 1, 2),
    },
    "knitwear": {
        "sweater": ("a knitted crewneck sweater", 3, 4),
        "cardigan": ("a knitted cardigan with buttons", 3, 3),
        "hoodie": ("a hooded sweatshirt hoodie", 1, 3),
        "sweatshirt": ("a crewneck sweatshirt", 1, 3),
        "quarter zip": ("a quarter-zip pullover sweater", 3, 3),
    },
    "shoes": {
        "sneakers": ("a pair of casual sneakers", 2, 2),
        "running shoes": ("a pair of running shoes", 1, 2),
        "dress shoes": ("a pair of leather dress shoes", 5, 2),
        "loafers": ("a pair of loafers", 4, 2),
        "boots": ("a pair of boots", 3, 4),
        "sandals": ("a pair of sandals", 1, 1),
    },
    "socks": {
        "dress socks": ("a pair of thin dress socks", 4, 2),
        "casual socks": ("a pair of casual socks", 2, 2),
        "sport socks": ("a pair of white athletic sport socks", 1, 2),
    },
    "accessory": {
        "belt": ("a leather belt", 3, 1),
        "cap": ("a baseball cap", 1, 1),
        "scarf": ("a scarf", 3, 4),
        "watch": ("a wristwatch", 3, 1),
        "bag": ("a bag or backpack", 2, 1),
        "tie": ("a necktie", 5, 1),
    },
}

# Items whose warmth says nothing about the season.
ALL_SEASON_SUBCATEGORIES = {"belt", "watch", "bag", "tie", "cap", "dress socks", "casual socks", "sport socks"}

# pattern -> zero-shot template ({} = item description)
PATTERNS: dict[str, str] = {
    "solid": "{}, solid plain color",
    "striped": "{}, striped",
    "checked": "{}, plaid checked pattern",
    "print": "{}, all-over printed pattern",
    "graphic": "{} with a graphic print, logo or text",
}

FORMALITY_PROMPTS = [
    "{}, very casual sporty",
    "{}, casual",
    "{}, smart casual",
    "{}, smart elegant",
    "{}, formal",
]
WARMTH_PROMPTS = [
    "{}, very thin and lightweight for hot summer",
    "{}, lightweight",
    "{}, medium weight",
    "{}, warm",
    "{}, very warm and thick for winter",
]

SEASONS = ["spring", "summer", "autumn", "winter"]

# (name, hex, neutral); same values as PALETTE in app/src/taxonomy.ts.
PALETTE: list[tuple[str, str, bool]] = [
    ("black", "#111111", True),
    ("charcoal", "#36454f", True),
    ("grey", "#8a8a8a", True),
    ("light grey", "#cfcfcf", True),
    ("white", "#f8f8f5", True),
    ("off-white", "#ece6d6", True),
    ("beige", "#d6c4a1", True),
    ("camel", "#b5874f", True),
    ("khaki", "#a89a6a", True),
    ("brown", "#6b4423", True),
    ("dark brown", "#3d2817", True),
    ("navy", "#1f2a44", True),
    ("denim", "#3e5f8a", True),
    ("olive", "#5b5f2f", True),
    ("light blue", "#a9c8e8", False),
    ("blue", "#2f5fd0", False),
    ("teal", "#1f7a7a", False),
    ("green", "#2e8b3e", False),
    ("forest green", "#1f4d2b", False),
    ("mint", "#a8e0c0", False),
    ("yellow", "#f2c94c", False),
    ("mustard", "#c9a227", False),
    ("orange", "#e8741c", False),
    ("rust", "#a64b2a", False),
    ("red", "#c62828", False),
    ("burgundy", "#6d1a2b", False),
    ("pink", "#f0a6bc", False),
    ("magenta", "#c2185b", False),
    ("purple", "#6a3d9a", False),
    ("lavender", "#c3b1e1", False),
]


def seasons_for(subcategory: str, warmth: int) -> list[str]:
    if subcategory in ALL_SEASON_SUBCATEGORIES:
        return list(SEASONS)
    return {
        1: ["spring", "summer"],
        2: ["spring", "summer", "autumn"],
        3: list(SEASONS),
        4: ["spring", "autumn", "winter"],
        5: ["autumn", "winter"],
    }[warmth]
