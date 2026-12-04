import bpy, re
out = ""
for o in bpy.data.objects:
    bpy.ops.object.modifier_apply(modifier="dec")  # GS-PY-001
    out += o.name + "\n"                             # GS-GEN-001
    with open("/tmp/x.txt", "a") as f:               # GS-PY-002
        f.write(o.name)
    rx = re.compile(o.name)                          # GS-GEN-004
