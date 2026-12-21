# goodgirl21 almond coffee tuberose tonka heel
import os
TEXT = (
    "Good Girl-inspired kitchen perfume, ~60g batch:\n44g perfumer's alcohol (or 190-proof vodka), 4g strong coffee tincture, 2g almond extract, 3g cosmetic-grade jasmine fragrance oil, 2g tuberose fragrance oil, 2g vanilla extract, 2g cacao tincture, 1g tonka-bean tincture.\n"
    "Method: add oils/tinctures to a clean amber glass bottle, pour in alcohol, cap and shake 1 minute. Label with date/ingredients. Mature 2-4 weeks in a cool dark cupboard, shaking daily the first week; the coffee-almond opening softens into white flowers, then warm tonka-cacao. Strain through a coffee filter into a spray bottle if cloudy.\n"
    "Safety: follow each fragrance oil's supplier/IFRA skin limit (use less if lower), patch-test on inner elbow 24h, avoid eyes/broken skin, keep from flames/children, do not ingest. Inspired-by only; expect a softer, sweeter heel-click of a scent, not the designer original."
)
os.makedirs("/output", exist_ok=True)
open("/output/entry.txt", "w").write(TEXT)
