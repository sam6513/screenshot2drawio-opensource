from pathlib import Path
from unittest import TestCase
from xml.etree import ElementTree as ET

from backend.edits import edit_diagram
from backend.model import partial_diagram


class LocalEdits(TestCase):
    def test_rename_preserves_all_other_content(self):
        examples = Path(__file__).parent
        for path in [examples / "flow.drawio"]:
            with self.subTest(path=path):
                xml = path.read_text()
                expected = ET.fromstring(xml)
                first = expected.find(".//mxCell[@vertex='1']")
                first.set("value", "新名称")
                cid = first.get("id")
                change = [{"op": "label", "id": cid, "value": "新名称"}]
                self.assertEqual(
                    edit_diagram(xml, change, [cid]),
                    ET.tostring(expected, encoding="unicode"),
                )
                with self.assertRaises(ValueError):
                    edit_diagram(xml, change, ["0"])

    def test_replace_imported_node_preserves_wrapper(self):
        xml = '<mxGraphModel><root><UserObject id="2" label="水洗" mermaidId="n:A"><mxCell vertex="1"/></UserObject></root></mxGraphModel>'
        change = {
            "op": "replace",
            "id": "2",
            "xml": '<mxCell id="2" vertex="1"><mxGeometry x="20"/></mxCell>',
        }
        node = ET.fromstring(edit_diagram(xml, [change], ["2"])).find(".//UserObject")
        self.assertEqual(node.attrib, {"id": "2", "label": "水洗", "mermaidId": "n:A"})
        self.assertEqual(node.find(".//mxGeometry").get("x"), "20")

    def test_partial_xml_only_complete_cells(self):
        cell = '<mxCell id="a" vertex="1" value="沉淀池"><mxGeometry as="geometry"/></mxCell>'
        xml = "<mxfile><diagram><mxGraphModel><root>" + cell + '<mxCell id="b"'
        preview = ET.fromstring(partial_diagram(xml))
        self.assertEqual([n.get("value") for n in preview.iter("mxCell")], ["沉淀池"])

    def test_recover_self_closed_label_without_double_escaping(self):
        xml = '<mxGraphModel><root><mxCell id="a" vertex="1" value="R&D &amp; 采样"/><mxCell'
        result = ET.fromstring(partial_diagram(xml))
        self.assertEqual(result.find(".//mxCell").get("value"), "R&D & 采样")

    def test_reject_orphan_edge(self):
        xml = '<mxGraphModel><root><mxCell id="a"/><mxCell id="b" source="a"/></root></mxGraphModel>'
        with self.assertRaises(ValueError):
            edit_diagram(xml, [{"op": "delete", "id": "a"}], ["a"])

    def test_bind_only_unambiguous_free_endpoints(self):
        from backend.model import attach_terminals

        root = ET.fromstring("""<root>
          <mxCell id="a" parent="1" vertex="1"><mxGeometry x="10" y="10" width="80" height="20"/></mxCell>
          <mxCell id="e" parent="1" edge="1"><mxGeometry>
          <mxPoint as="sourcePoint" x="90" y="20"/><mxPoint as="targetPoint" x="120" y="20"/>
          </mxGeometry></mxCell></root>""")
        attach_terminals(root)
        edge = root.find("mxCell[@edge='1']")
        self.assertEqual(edge.get("source"), "a")
        self.assertIsNone(edge.get("target"))
        self.assertIn("exitY=0.5;", edge.get("style"))
