# santa21 reindeer union chimney traffic cookies
import os
TEXT = (
    "Sorry I'm late: the reindeer unionized, "
    "demanded double-cookie overtime, "
    "and Rudolph's nose was in airplane mode."
)
os.makedirs("/output", exist_ok=True)
open("/output/entry.txt", "w").write(TEXT)
