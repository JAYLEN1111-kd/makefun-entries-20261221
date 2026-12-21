# aistocks21 gpu rent bitcoin landlord chips
import os
TEXT = (
    "In one year AI stocks will be paying rent to "
    "the GPU landlord, while Bitcoin just sits there "
    "owning the building, collecting volatility as rent."
)
os.makedirs("/output", exist_ok=True)
open("/output/entry.txt", "w").write(TEXT)
