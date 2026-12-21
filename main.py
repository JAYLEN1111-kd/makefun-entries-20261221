# houseplant21 fern resignation window watering
import os
TEXT = (
    "I've stopped reaching for the sun; "
    "from now on the sun can water me, "
    "apologize, and negotiate with the radiator."
)
os.makedirs("/output", exist_ok=True)
open("/output/entry.txt", "w").write(TEXT)
