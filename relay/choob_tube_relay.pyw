# No-console launcher (run with pythonw / pyw). Same process as choob_tube_relay.py.
import runpy
from pathlib import Path
runpy.run_path(str(Path(__file__).with_name("choob_tube_relay.py")), run_name="__main__")
