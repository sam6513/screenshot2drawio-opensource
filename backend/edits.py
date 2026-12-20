"""Apply an AI edit to the exported draw.io page, preserving untargeted cells."""

import asyncio
import json
from pathlib import Path
from xml.etree import ElementTree as ET

from defusedxml.ElementTree import fromstring


def edit_diagram(xml, changes, selected, page_id=None, *, infer_selection=True):
    doc = fromstring(xml)
    pages = doc.findall("diagram") if doc.tag == "mxfile" else [doc]
    if selected and len(pages) > 1 and infer_selection:
        pages = [
            page
            for page in pages
            if set(selected) <= {cell.get("id") for cell in page.findall(".//root/*")}
        ]
        if len(pages) != 1:
            raise ValueError("选区无法唯一确定页面")
    if page_id and doc.tag == "mxfile":
        pages = [page for page in pages if page.get("id") == page_id]
    if len(pages) != 1:
        raise ValueError("需要指定编辑页")
    root = pages[0].find(".//root")
    if root is None or not changes:
        raise ValueError("缺少可编辑的图形或修改内容")
    cells = {cell.get("id"): cell for cell in root}
    if selected and not set(selected) <= cells.keys():
        raise ValueError("选区与画布不匹配")
    touched = set()
    for change in changes:
        cid, op = change["id"], change["op"]
        if not cid or cid in ("0", "1") or cid in touched:
            raise ValueError("图形编号无效")
        touched.add(cid)
        old = cells.get(cid)
        if op == "add":
            if old is not None or selected:
                raise ValueError("不能在选区外新增图形")
        elif old is None or (selected and cid not in selected):
            raise ValueError("目标图形不在编辑范围内")
        if op == "label":
            old.set("value" if old.tag == "mxCell" else "label", change["value"])
        elif op == "delete":
            root.remove(old)
        elif op in ("add", "replace"):
            new = fromstring(change["xml"])
            if new.tag != "mxCell" or new.get("id") != cid:
                raise ValueError("节点格式无效")
            if old is not None:
                if old.tag != "mxCell":
                    # Mermaid imports put the ID and label on a UserObject wrapper.
                    new.attrib.pop("id")
                    if "value" in new.attrib:
                        old.set("label", new.attrib.pop("value"))
                    old.remove(old.find("mxCell"))
                    old.append(new)
                    continue
                root.insert(list(root).index(old), new)
                root.remove(old)
            else:
                root.append(new)
        else:
            raise ValueError("未知修改操作")
    ids = {cell.get("id") for cell in root}
    for cell in root.iter("mxCell"):
        if any(
            cell.get(attr) not in ids
            for attr in ("parent", "source", "target")
            if attr in cell.attrib
        ):
            raise ValueError("修改后存在悬空连接")
    return ET.tostring(doc, encoding="unicode")


async def layout_page(xml, direction, page_id):
    """Lay out the current flat process graph, retaining native cells and labels."""
    doc = fromstring(xml)
    pages = doc.findall("diagram") if doc.tag == "mxfile" else [doc]
    if page_id and doc.tag == "mxfile":
        pages = [p for p in pages if p.get("id") == page_id]
    if len(pages) != 1 or direction not in ("RIGHT", "DOWN", "LEFT", "UP"):
        raise ValueError("需要指定页面和排版方向")
    cells = {}
    for item in pages[0].findall(".//root/*"):
        cell = item if item.tag == "mxCell" else item.find("mxCell")
        if cell is not None:
            cells[item.get("id")] = cell
    roots = {cid for cid, cell in cells.items() if cell.get("parent") is None}
    layers = {cid for cid, cell in cells.items() if cell.get("parent") in roots}
    groups = {obj.get("id") for obj in pages[0].findall(".//root/*[@mermaidData]")}
    content = {
        cell.get("parent")
        for cid, cell in cells.items()
        if cid not in groups
        and cell.get("vertex") == "1"
        and cells.get(cell.get("parent")) is not None
        and cells[cell.get("parent")].get("edge") != "1"
    }
    if groups and len(content) != 1:
        raise ValueError("当前页包含多个独立图组")
    nodes, edges = [], []
    for cid, cell in cells.items():
        parent = cell.get("parent")
        if cid in groups:
            continue
        if cell.get("vertex") == "1":
            if parent not in layers | groups:
                if parent in cells and cells[parent].get("edge") == "1":
                    continue  # Relative edge labels travel with their edge.
                raise ValueError("含嵌套图形的页面暂不支持整图排版")
            geom = cell.find("mxGeometry")
            nodes.append(
                {
                    "id": cid,
                    "width": float(geom.get("width", 1)),
                    "height": float(geom.get("height", 1)),
                }
            )
        elif cell.get("edge") == "1":
            edges.append(
                {
                    "id": cid,
                    "sources": [cell.get("source")],
                    "targets": [cell.get("target")],
                }
            )
    graph = {
        "id": "__layout__",
        "layoutOptions": {
            "elk.algorithm": "layered",
            "elk.direction": direction,
            "elk.edgeRouting": "ORTHOGONAL",
            "elk.layered.spacing.nodeNodeBetweenLayers": "85",
            "elk.spacing.nodeNode": "50",
        },
        "children": nodes,
        "edges": edges,
    }
    proc = await asyncio.create_subprocess_exec(
        "node",
        str(Path(__file__).with_name("layout.cjs")),
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.DEVNULL,
    )
    try:
        output, _ = await asyncio.wait_for(
            proc.communicate(json.dumps(graph).encode()), 30
        )
    finally:
        if proc.returncode is None:
            proc.kill()
            await proc.wait()
    if proc.returncode:
        raise ValueError("当前图件的连线无法自动排版")
    layout = json.loads(output)
    for group in groups & content:
        geometry = cells[group].find("mxGeometry")
        geometry.attrib.update({key: str(layout[key]) for key in ("width", "height")})
    for node in layout["children"]:
        geom = cells[node["id"]].find("mxGeometry")
        geom.attrib.update({key: str(node[key]) for key in ("x", "y")})
    for edge in layout["edges"]:
        cell = cells[edge["id"]]
        geom = cell.find("mxGeometry")
        points = geom.find("Array[@as='points']")
        if points is not None:
            geom.remove(points)
        section = edge["sections"][0]
        waypoints = ET.SubElement(geom, "Array", {"as": "points"})
        for point in section.get("bendPoints", []):
            ET.SubElement(waypoints, "mxPoint", {k: str(point[k]) for k in ("x", "y")})
        style = [
            part
            for part in cell.get("style", "").split(";")
            if part
            and not part.startswith(("entry", "exit", "edgeStyle=", "noEdgeStyle="))
        ]
        for prefix, point, terminal in (
            ("exit", section["startPoint"], edge["sources"][0]),
            ("entry", section["endPoint"], edge["targets"][0]),
        ):
            box = cells[terminal].find("mxGeometry")
            for axis, size in (("x", "width"), ("y", "height")):
                fraction = (point[axis] - float(box.get(axis))) / max(
                    1, float(box.get(size))
                )
                style.append(f"{prefix}{axis.upper()}={fraction:.4f}")
        cell.set("style", ";".join(style) + ";edgeStyle=none;")
    return ET.tostring(doc, encoding="unicode")
