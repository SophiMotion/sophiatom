# SophiAtom local STEP export

Sophi atom edits dimensions and exports STEP solids through CadQuery and Open Cascade on this computer. The static preview and the stock STEP come from the supplied Fusion export. Modified parts use a local parametric reconstruction of the same assembly. Unaffected parts, the electronic components, and the wheel mounting interfaces come from the supplied STEP. Exported STEP files contain solid geometry. Save the project JSON to keep the editable values.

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

