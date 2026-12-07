# SophiAtom local STEP export

On GitHub Pages, the CAD editor runs Open Cascade in a browser worker. Edits rebuild the solid geometry automatically and **Download STEP** exports the current assembly on the device. The first edit loads the CAD engine and the stock model. The workshop server uses the local CadQuery runtime when it is available.

Sophi atom edits dimensions and exports STEP solids through CadQuery and Open Cascade on this computer. The V2 preview uses the supplied IGES. The stock STEP converts the same 17 components to STEP. The circuit board was healed during conversion and retains its 176 solids. Vite expands the stored STEP archive when it starts or builds, making the standard STEP available to the website and the local CAD engine. Modified parts use a local parametric reconstruction of the same assembly. Unaffected parts, the electronic components, and the wheel mounting interfaces come from the supplied STEP. Exported STEP files contain solid geometry. Save the project JSON to keep the editable values.

From the project folder on Windows, install the local CAD runtime once:

```powershell
$env:UV_PYTHON_INSTALL_DIR = Join-Path (Get-Location).Path '.cad-python'
uv venv --python 3.12 --managed-python --no-project .cad-venv
uv pip install --python .cad-venv/Scripts/python.exe -r cad/requirements.txt
npm ci
npm run build
npm start
```

Open http://127.0.0.1:5186/ and change values under **CAD parameters**. The preview rebuilds automatically after you pause editing. **Download STEP** generates a solid assembly from the displayed values directly. Base width sets the axle size automatically. The top plate uses an 8 mm stud grid and avoids the mounting holes. The editor rejects dimensions that leave insufficient space for the selected wheel or stud pattern. Generation can take up to a minute locally.

To re-import and check the modified STEP:

```powershell
& .cad-venv/Scripts/python.exe tests/test_makerfair.py public/model/SophiAtom.step
```

