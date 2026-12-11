#!/usr/bin/env python3
"""Builds the Testing Library sample records shipped in public/testing-library.

Each folder holds one asset: photographs, PDF paperwork and an asset.json manifest.
Run from the project root:  python3 scripts/build-library.py
"""

import json
import os
from datetime import date

from PIL import Image
from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas as pdfcanvas
from reportlab.platypus import (KeepTogether, Paragraph, SimpleDocTemplate,
                                Spacer, Table, TableStyle)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "testing-library")
SOURCE = os.path.join(os.path.dirname(ROOT), "library-src")

INK = colors.HexColor("#12211f")
MUTED = colors.HexColor("#5a6b68")
ACCENT = colors.HexColor("#2f7d6f")
LINE = colors.HexColor("#dfe6e4")
PAPER = colors.HexColor("#f6f9f8")

ASSETS = [
    {
        "slug": "gold-bullion-1kg",
        "reference": "AP-AU-1002",
        "name": "1 kg Fine Gold Bullion Bar",
        "tagline": "Cast 999.9 fine gold with an unbroken assay and custody record.",
        "category": {"key": "precious-metals-commodities", "label": "Precious Metals & Commodities"},
        "assetType": {"key": "gold", "label": "Gold"},
        "description": (
            "A single cast bar of 999.9 fine gold produced by Alpine Refining in November 2023 and held in "
            "allocated storage since. The bar keeps its original sealed assay card, and every transfer of "
            "physical custody is documented, so the weight, fineness and holder history can be reconciled "
            "without opening the packaging."
        ),
        "manufacturer": "Alpine Refining AG",
        "model": "Cast Bar 1000 g",
        "serialNumber": "ALP-AU-2417",
        "year": "2023",
        "condition": "excellent",
        "location": {"country": "Switzerland", "city": "Zurich"},
        "specs": [
            {"label": "Fineness", "value": "999.9", "unit": "\u2030"},
            {"label": "Net weight", "value": "1000", "unit": "g"},
            {"label": "Gross weight, sealed", "value": "1000.4", "unit": "g"},
            {"label": "Dimensions", "value": "88 x 44 x 8", "unit": "mm"},
            {"label": "Bar type", "value": "Cast"},
            {"label": "Refiner mark", "value": "ALP"},
            {"label": "Assay method", "value": "Fire assay with XRF cross-check"},
            {"label": "Packaging", "value": "Sealed assay card"},
        ],
        "inspection": {
            "date": "2026-09-18",
            "body": "Swiss Assay Bureau",
            "result": "Pass",
            "note": "Weight and dimensions inside tolerance. Seal intact, serial legible, no surface damage.",
        },
        "highlights": [
            "999.9 fine gold, single cast bar",
            "Sealed assay card with matching serial",
            "Allocated vault storage in Zurich",
            "Three custody transfers documented since 2023",
        ],
        "images": [
            {"file": "photo-1.jpg", "role": "main", "caption": "Bar standing, refiner mark and serial visible"},
            {"file": "photo-2.jpg", "role": "gallery", "caption": "Cast surface texture under raking light"},
        ],
        "documents": [
            {"file": "assay-certificate.pdf", "name": "Assay certificate", "kind": "Certificate",
             "summary": "Fineness, weight and serial issued at production."},
            {"file": "custody-record.pdf", "name": "Chain of custody record", "kind": "Record",
             "summary": "Every handover since the bar left the refinery."},
            {"file": "storage-receipt.pdf", "name": "Vault storage receipt", "kind": "Receipt",
             "summary": "Allocated storage position and audit confirmation."},
        ],
        "source": ["au-bar-1.png", "au-bar-2.png"],
    },
    {
        "slug": "rooftop-solar-248kwp",
        "reference": "AP-SOL-2204",
        "name": "Rooftop Solar Array, 248 kWp",
        "tagline": "452 modules across two roof planes, grid connected since 2022.",
        "category": {"key": "energy", "label": "Energy Assets"},
        "assetType": {"key": "solar-array", "label": "Solar array"},
        "description": (
            "A commercial rooftop photovoltaic plant on a logistics building near Seville. The array uses "
            "452 monocrystalline modules at 550 Wp each and six string inverters, and has produced within "
            "four percent of its modelled yield in every full year of operation. Commissioning and string "
            "test reports are attached, together with the module warranty schedule."
        ),
        "manufacturer": "Helios Module Works",
        "model": "HM-550M",
        "serialNumber": "HM550-248-2022",
        "year": "2022",
        "condition": "excellent",
        "location": {"country": "Spain", "city": "Seville"},
        "specs": [
            {"label": "Peak capacity", "value": "248", "unit": "kWp"},
            {"label": "Modules", "value": "452 x 550", "unit": "Wp"},
            {"label": "Inverters", "value": "6 x 40", "unit": "kW"},
            {"label": "Annual yield, 2025", "value": "412", "unit": "MWh"},
            {"label": "Commissioned", "value": "2022-05-12"},
            {"label": "Tilt", "value": "12", "unit": "deg"},
            {"label": "Azimuth", "value": "180", "unit": "deg"},
            {"label": "Grid connection", "value": "400", "unit": "V"},
        ],
        "inspection": {
            "date": "2026-10-02",
            "body": "Andalusia Electrical Compliance",
            "result": "Pass",
            "note": "Insulation resistance and string currents within range. No thermal hotspots above 8 K.",
        },
        "highlights": [
            "248 kWp across two roof planes",
            "Six string inverters, monitored per string",
            "Commissioned May 2022, grid connected",
            "Yield within four percent of the model",
        ],
        "images": [
            {"file": "photo-1.jpg", "role": "main", "caption": "Array from above, both roof planes"},
            {"file": "photo-2.jpg", "role": "gallery", "caption": "Inverter room and combiner cabinets"},
        ],
        "documents": [
            {"file": "commissioning-report.pdf", "name": "Commissioning report", "kind": "Report",
             "summary": "Handover measurements, settings and sign-off."},
            {"file": "string-test-report.pdf", "name": "String test report", "kind": "Report",
             "summary": "Per-string current, voltage and insulation results."},
            {"file": "warranty-schedule.pdf", "name": "Warranty schedule", "kind": "Warranty",
             "summary": "Module, inverter and mounting coverage to 2047."},
        ],
        "source": ["solar-1.png", "solar-2.png"],
    },
    {
        "slug": "five-axis-cnc-kx800",
        "reference": "AP-CNC-3310",
        "name": "5-Axis CNC Machining Centre",
        "tagline": "800 mm travels, 18,000 rpm spindle, 12,480 recorded hours.",
        "category": {"key": "industrial-equipment", "label": "Industrial Equipment"},
        "assetType": {"key": "cnc-tooling", "label": "CNC tooling"},
        "description": (
            "A five-axis vertical machining centre used for aluminium and titanium structural parts. The "
            "machine has a 60-station tool magazine, an 18,000 rpm spindle and a trunnion table, and has run "
            "12,480 spindle hours. A geometric inspection to ISO 230-2 was carried out in 2026 and the "
            "service history lists every intervention since installation."
        ),
        "manufacturer": "Kernwerk Precision",
        "model": "KX-800/5X",
        "serialNumber": "KX8-11842",
        "year": "2019",
        "condition": "good",
        "location": {"country": "Germany", "city": "Stuttgart"},
        "specs": [
            {"label": "Travel X", "value": "800", "unit": "mm"},
            {"label": "Travel Y", "value": "600", "unit": "mm"},
            {"label": "Travel Z", "value": "500", "unit": "mm"},
            {"label": "Spindle speed", "value": "18000", "unit": "rpm"},
            {"label": "Tool magazine", "value": "60", "unit": "pockets"},
            {"label": "Positioning accuracy", "value": "+/-5", "unit": "um"},
            {"label": "Operating hours", "value": "12480", "unit": "h"},
            {"label": "Machine weight", "value": "9800", "unit": "kg"},
        ],
        "inspection": {
            "date": "2026-08-27",
            "body": "Kernwerk Field Service",
            "result": "Pass with note",
            "note": "Linear accuracy inside tolerance. A-axis backlash 4 um above nominal, scheduled for adjustment.",
        },
        "highlights": [
            "Five-axis simultaneous machining",
            "60-station magazine, 18,000 rpm",
            "Geometric inspection to ISO 230-2",
            "Complete service history since 2019",
        ],
        "images": [
            {"file": "photo-1.jpg", "role": "main", "caption": "Machine enclosure and control panel"},
            {"file": "photo-2.jpg", "role": "gallery", "caption": "Workpiece and fixture through the window"},
        ],
        "documents": [
            {"file": "inspection-protocol.pdf", "name": "Geometric inspection protocol", "kind": "Report",
             "summary": "ISO 230-2 results for all five axes."},
            {"file": "service-history.pdf", "name": "Service history", "kind": "Record",
             "summary": "Every maintenance visit and part replaced."},
            {"file": "ce-declaration.pdf", "name": "Declaration of conformity", "kind": "Certificate",
             "summary": "Machinery Directive 2006/42/EC declaration."},
        ],
        "source": ["cnc-1.png", "cnc-2.png"],
    },
    {
        "slug": "feeder-container-vessel",
        "reference": "AP-MRV-7002",
        "name": "1,850 TEU Feeder Container Vessel",
        "tagline": "Classed feeder ship with current survey status and tonnage papers.",
        "category": {"key": "aviation-marine", "label": "Aviation & Marine"},
        "assetType": {"key": "marine-vessel", "label": "Marine vessel"},
        "description": (
            "A geared feeder container vessel trading on short-sea routes in northern Europe. The ship "
            "carries 1,850 TEU with 180 reefer plugs and is classed by NorthClass Register with surveys "
            "current to 2027. Tonnage, load line and class documents are included, and the hull was last "
            "dry-docked in 2025."
        ),
        "manufacturer": "Ningbo Coast Shipbuilding",
        "model": "NC-1850F",
        "serialNumber": "IMO 9384721",
        "year": "2016",
        "condition": "good",
        "location": {"country": "Netherlands", "city": "Rotterdam"},
        "specs": [
            {"label": "Container capacity", "value": "1850", "unit": "TEU"},
            {"label": "Reefer plugs", "value": "180"},
            {"label": "Deadweight", "value": "24600", "unit": "t"},
            {"label": "Length overall", "value": "172.4", "unit": "m"},
            {"label": "Beam", "value": "27.6", "unit": "m"},
            {"label": "Draught", "value": "9.5", "unit": "m"},
            {"label": "Main engine", "value": "14200", "unit": "kW"},
            {"label": "Service speed", "value": "19.2", "unit": "kn"},
        ],
        "inspection": {
            "date": "2026-07-14",
            "body": "NorthClass Register",
            "result": "Pass",
            "note": "Intermediate survey completed without conditions. Hull coatings rated good.",
        },
        "highlights": [
            "1,850 TEU with 180 reefer plugs",
            "Class surveys current to 2027",
            "Dry-docked in 2025",
            "Short-sea trading, northern Europe",
        ],
        "images": [
            {"file": "photo-1.jpg", "role": "main", "caption": "Vessel under way, fully loaded"},
            {"file": "photo-2.jpg", "role": "gallery", "caption": "Deck, lashing and bridge structure"},
        ],
        "documents": [
            {"file": "class-certificate.pdf", "name": "Class certificate", "kind": "Certificate",
             "summary": "Hull and machinery class, valid to 2027."},
            {"file": "tonnage-certificate.pdf", "name": "Tonnage certificate", "kind": "Certificate",
             "summary": "Gross and net tonnage under the 1969 Convention."},
            {"file": "survey-status.pdf", "name": "Survey status report", "kind": "Report",
             "summary": "Survey dates, due items and conditions."},
        ],
        "source": ["vessel-1.png", "vessel-2.png"],
    },
    {
        "slug": "steel-chronograph-1968",
        "reference": "AP-WCH-9009",
        "name": "Steel Chronograph, Calibre 42",
        "tagline": "1968 manual-wind chronograph with a documented service history.",
        "category": {"key": "watches-jewellery", "label": "Watches & Jewellery"},
        "assetType": {"key": "watches", "label": "Watches"},
        "description": (
            "A 38 mm steel chronograph from 1968 with a silver sunburst dial, two registers and a manual "
            "calibre 42 movement. The watch was serviced in March 2024, when the chronograph was rebuilt and "
            "the case was left unpolished. A timing report recorded +4 seconds per day after the service."
        ),
        "manufacturer": "Meridian Horlogerie",
        "model": "Calibre 42 Chronograph",
        "serialNumber": "MH-1968-04217",
        "year": "1968",
        "condition": "good",
        "location": {"country": "Switzerland", "city": "Geneva"},
        "specs": [
            {"label": "Case diameter", "value": "38", "unit": "mm"},
            {"label": "Case material", "value": "Stainless steel"},
            {"label": "Movement", "value": "Manual wind, calibre 42"},
            {"label": "Jewels", "value": "17"},
            {"label": "Power reserve", "value": "42", "unit": "h"},
            {"label": "Frequency", "value": "18000", "unit": "vph"},
            {"label": "Last service", "value": "2024-03"},
            {"label": "Rate after service", "value": "+4", "unit": "s/day"},
        ],
        "inspection": {
            "date": "2026-06-05",
            "body": "Meridian Atelier",
            "result": "Pass",
            "note": "Case unpolished, dial original, chronograph zeroes cleanly. Crystal replaced in 2024.",
        },
        "highlights": [
            "Original dial and unpolished case",
            "Serviced March 2024 with timing report",
            "Manual calibre 42, 17 jewels",
            "Documented provenance since 1998",
        ],
        "images": [
            {"file": "photo-1.jpg", "role": "main", "caption": "Dial, hands and registers"},
            {"file": "photo-2.jpg", "role": "gallery", "caption": "Caseback, crown and lugs"},
        ],
        "documents": [
            {"file": "service-record.pdf", "name": "Service record", "kind": "Record",
             "summary": "Work carried out at the 2024 service."},
            {"file": "timing-report.pdf", "name": "Timing report", "kind": "Report",
             "summary": "Rate and amplitude in six positions."},
            {"file": "provenance-note.pdf", "name": "Provenance note", "kind": "Record",
             "summary": "Ownership chain recorded without personal details."},
        ],
        "source": ["watch-1.png", "watch-2.png"],
    },
    {
        "slug": "lisbon-apartment-t3",
        "reference": "AP-RES-4413",
        "name": "Three-room apartment, Lisbon",
        "tagline": "96 m2 fourth-floor apartment with parking and an A energy rating.",
        "category": {"key": "real-estate", "label": "Real Estate"},
        "assetType": {"key": "residential", "label": "Residential"},
        "description": (
            "A two-bedroom apartment of 96 m2 gross on the fourth floor of a 2018 building in eastern "
            "Lisbon, with one parking space and a storage room. The unit has an A energy rating, retains the "
            "original floor plan and is covered by a ten-year structural warranty from 2018. The "
            "condominium budget and energy certificate are attached."
        ),
        "manufacturer": "",
        "model": "T3",
        "serialNumber": "PT-LSB-018-4412",
        "year": "2018",
        "condition": "excellent",
        "location": {"country": "Portugal", "city": "Lisbon"},
        "specs": [
            {"label": "Gross area", "value": "96", "unit": "m2"},
            {"label": "Net area", "value": "84", "unit": "m2"},
            {"label": "Bedrooms", "value": "2"},
            {"label": "Bathrooms", "value": "2"},
            {"label": "Floor", "value": "4 of 6"},
            {"label": "Energy rating", "value": "A"},
            {"label": "Parking spaces", "value": "1"},
            {"label": "Year built", "value": "2018"},
        ],
        "inspection": {
            "date": "2026-09-30",
            "body": "Tejo Building Surveyors",
            "result": "Pass",
            "note": "No structural findings. Windows and ventilation as built, common areas well maintained.",
        },
        "highlights": [
            "96 m2 gross, fourth floor with lift",
            "A energy rating since 2018",
            "One parking space and storage room",
            "Structural warranty valid to 2028",
        ],
        "images": [
            {"file": "photo-1.jpg", "role": "main", "caption": "Living room with tall shuttered windows"},
            {"file": "photo-2.jpg", "role": "gallery", "caption": "Facade and balconies"},
        ],
        "documents": [
            {"file": "energy-certificate.pdf", "name": "Energy performance certificate", "kind": "Certificate",
             "summary": "A rating, issued 2025."},
            {"file": "floor-plan.pdf", "name": "Floor plan", "kind": "Record",
             "summary": "Measured plan with room areas."},
            {"file": "condominium-statement.pdf", "name": "Condominium statement", "kind": "Report",
             "summary": "Budget, reserve fund and works planned."},
        ],
        "source": ["apartment-1.png", "apartment-2.png"],
    },
]


DOC_COPY = {
    ("gold-bullion-1kg", "assay-certificate.pdf"): {
        "body": "Issued by the refinery at the end of production, this certificate states the fineness, the exact weight and the serial number stamped on the bar. The seal was applied after the assay and has not been opened since.",
        "rows": [["Certificate number", "ALP-AC-2417"], ["Issue date", "2023-11-08"],
                 ["Assay result", "999.9 parts per thousand gold"], ["Measured weight", "1000.02 g"],
                 ["Method", "Fire assay with XRF cross-check"], ["Signed by", "Chief assayers, Alpine Refining"]],
    },
    ("gold-bullion-1kg", "custody-record.pdf"): {
        "body": "The custody record lists every physical handover of the bar since it left the refinery, together with the condition of the sealed card at each step. Private holders are identified by role only, never by name.",
        "rows": [["2023-11-08", "Refinery vault, Zurich"], ["2024-02-19", "Insured carrier, seal checked"],
                 ["2024-02-21", "Allocated vault, Zurich"], ["2026-09-18", "Inspection, seal intact"],
                 ["Transfers recorded", "3"]],
    },
    ("gold-bullion-1kg", "storage-receipt.pdf"): {
        "body": "Confirms that the bar is held as an allocated position rather than as part of a pooled holding, and lists the storage tariff and the last vault audit.",
        "rows": [["Storage type", "Allocated"], ["Vault", "Zurich, zone B"],
                 ["Annual tariff", "0.12 percent of value"], ["Last vault audit", "2026-09-30"],
                 ["Insurance", "All risk, vault to vault"]],
    },
    ("rooftop-solar-248kwp", "commissioning-report.pdf"): {
        "body": "Records the handover tests carried out on 12 May 2022: insulation resistance, open-circuit voltage and short-circuit current per string, and the inverter configuration. All fourteen strings passed at the first attempt.",
        "rows": [["Commissioning date", "2022-05-12"], ["Strings tested", "14"],
                 ["Insulation resistance", "above 40 MOhm"], ["Irradiance at test", "890 W/m2"],
                 ["Inverters configured", "6 of 6"], ["Grid connection approved", "2022-05-19"]],
    },
    ("rooftop-solar-248kwp", "string-test-report.pdf"): {
        "body": "The annual string test was performed in October 2026. Currents sit within 2.1 percent of each other across both roof planes and no string falls below 92 percent of its modelled value.",
        "rows": [["Strings measured", "14"], ["Current spread", "2.1 percent"],
                 ["Lowest string", "94.6 percent of model"], ["Thermal hotspots", "none above 8 K"],
                 ["Next test due", "2027-10"]],
    },
    ("rooftop-solar-248kwp", "warranty-schedule.pdf"): {
        "body": "Summarises the coverage that transfers with the asset: product and performance warranty on the modules, five years on the inverters and twenty-five years on the mounting structure.",
        "rows": [["Modules, product", "15 years, to 2037"], ["Modules, performance", "30 years, to 2052"],
                 ["Inverters", "5 years, to 2027"], ["Mounting structure", "25 years, to 2047"],
                 ["Workmanship", "10 years, to 2032"]],
    },
    ("five-axis-cnc-kx800", "inspection-protocol.pdf"): {
        "body": "A geometric inspection to ISO 230-2 was carried out on 27 August 2026. Positioning accuracy and repeatability were measured on all five axes with a laser interferometer; one axis carries an advisory note.",
        "rows": [["Standard", "ISO 230-2:2014"], ["X axis", "plus or minus 3.1 um"],
                 ["Y axis", "plus or minus 3.4 um"], ["Z axis", "plus or minus 2.9 um"],
                 ["A axis", "backlash 4 um above nominal"], ["Ambient", "20.4 C"]],
    },
    ("five-axis-cnc-kx800", "service-history.pdf"): {
        "body": "The service history lists every intervention since installation in 2019, including the spindle replacement in 2023 and the annual geometry check.",
        "rows": [["Installed", "2019-04"], ["Spindle replaced", "2023-06"],
                 ["Last geometry check", "2026-08"], ["Coolant system overhaul", "2025-02"],
                 ["Next service due", "2027-02"]],
    },
    ("five-axis-cnc-kx800", "ce-declaration.pdf"): {
        "body": "Declaration of conformity issued by the manufacturer under the Machinery Directive, listing the harmonised standards applied to this machine.",
        "rows": [["Directive", "2006/42/EC"], ["Standards", "EN ISO 12100, EN 60204-1"],
                 ["Issued", "2019-03-14"], ["Serial covered", "KX8-11842"]],
    },
    ("feeder-container-vessel", "class-certificate.pdf"): {
        "body": "Confirms that hull, machinery and equipment are classed with NorthClass Register and that all surveys are current, with no outstanding conditions of class.",
        "rows": [["Class notation", "+100A1 Container ship"], ["Valid to", "2027-04-30"],
                 ["Last special survey", "2025-05"], ["Conditions of class", "none"],
                 ["Issued", "2025-05-18"]],
    },
    ("feeder-container-vessel", "tonnage-certificate.pdf"): {
        "body": "Tonnage measurement under the International Convention on Tonnage Measurement of Ships, 1969, as amended.",
        "rows": [["Gross tonnage", "18,420"], ["Net tonnage", "7,960"],
                 ["Convention", "1969"], ["Issued", "2016-09-02"]],
    },
    ("feeder-container-vessel", "survey-status.pdf"): {
        "body": "Survey status at the date of issue, including items due within the next twelve months and any outstanding conditions.",
        "rows": [["Intermediate survey", "2026-07-14"], ["Next annual survey", "2027-01"],
                 ["Dry docking due", "2028-05"], ["Outstanding conditions", "none"]],
    },
    ("steel-chronograph-1968", "service-record.pdf"): {
        "body": "The watch was fully serviced in March 2024. The chronograph mechanism was rebuilt, the crystal replaced and the case left unpolished at the owner's request.",
        "rows": [["Service date", "2024-03-11"], ["Work", "full movement service"],
                 ["Parts", "mainspring, crystal, gaskets"], ["Case polished", "no"],
                 ["Warranty", "24 months"]],
    },
    ("steel-chronograph-1968", "timing-report.pdf"): {
        "body": "Rate and amplitude measured in six positions after the service, with the chronograph both running and stopped.",
        "rows": [["Dial up", "+3 s/day"], ["Dial down", "+5 s/day"], ["Crown left", "+4 s/day"],
                 ["Crown right", "+4 s/day"], ["Amplitude", "268 degrees"], ["Beat error", "0.2 ms"]],
    },
    ("steel-chronograph-1968", "provenance-note.pdf"): {
        "body": "A record of the documented ownership chain, kept without personal details: each entry states the year and the capacity in which the watch changed hands.",
        "rows": [["1968", "first retail, Geneva"], ["1998", "private collection"],
                 ["2011", "auction, lot 214"], ["2024", "current collection"],
                 ["Papers", "original guarantee retained"]],
    },
    ("lisbon-apartment-t3", "energy-certificate.pdf"): {
        "body": "Energy performance certificate issued for the unit in 2025, covering the building envelope, glazing, ventilation and domestic hot water.",
        "rows": [["Rating", "A"], ["Primary energy", "48 kWh/m2 per year"], ["Valid to", "2035"],
                 ["Issued", "2025-04-02"], ["Assessor", "independent, registered"]],
    },
    ("lisbon-apartment-t3", "floor-plan.pdf"): {
        "body": "Measured floor plan of the unit at 1:100 with gross and net areas per room, including the parking space and storage room on level minus one.",
        "rows": [["Gross area", "96 m2"], ["Net area", "84 m2"], ["Living room", "26.4 m2"],
                 ["Bedrooms", "14.2 and 12.8 m2"], ["Balcony", "6.1 m2"], ["Storage", "4.0 m2"]],
    },
    ("lisbon-apartment-t3", "condominium-statement.pdf"): {
        "body": "The 2026 condominium budget, reserve fund position and the works approved at the last general meeting.",
        "rows": [["Units in building", "24"], ["Monthly fee", "62 EUR"], ["Reserve fund", "148,000 EUR"],
                 ["Approved works", "lift modernisation, 2027"], ["Arrears", "none"]],
    },
}


def styles():
    base = getSampleStyleSheet()
    return {
        "eyebrow": ParagraphStyle("eyebrow", parent=base["Normal"], fontName="Helvetica-Bold",
                                  fontSize=7.5, textColor=ACCENT, leading=10, spaceAfter=2),
        "title": ParagraphStyle("title", parent=base["Title"], fontName="Helvetica-Bold", fontSize=19,
                                textColor=INK, alignment=TA_LEFT, leading=23, spaceAfter=4),
        "subtitle": ParagraphStyle("subtitle", parent=base["Normal"], fontName="Helvetica",
                                   fontSize=9.5, textColor=MUTED, leading=13, spaceAfter=12),
        "body": ParagraphStyle("body", parent=base["Normal"], fontName="Helvetica", fontSize=9,
                               textColor=INK, leading=13.5, spaceAfter=8),
        "h2": ParagraphStyle("h2", parent=base["Normal"], fontName="Helvetica-Bold", fontSize=9.5,
                             textColor=INK, leading=12, spaceBefore=10, spaceAfter=6),
        "cell": ParagraphStyle("cell", parent=base["Normal"], fontName="Helvetica", fontSize=8.5,
                               textColor=INK, leading=11.5),
        "cellmuted": ParagraphStyle("cellmuted", parent=base["Normal"], fontName="Helvetica", fontSize=8.5,
                                    textColor=MUTED, leading=11.5),
        "note": ParagraphStyle("note", parent=base["Normal"], fontName="Helvetica-Oblique", fontSize=8,
                               textColor=MUTED, leading=12),
    }


def header_footer(doc, asset, doc_label, doc_id):
    def draw(c, d):
        width, height = A4
        c.saveState()
        c.setFillColor(PAPER)
        c.rect(0, height - 26 * mm, width, 26 * mm, stroke=0, fill=1)
        c.setFillColor(ACCENT)
        c.rect(0, height - 26 * mm, 3 * mm, 26 * mm, stroke=0, fill=1)
        c.setFillColor(INK)
        c.setFont("Helvetica-Bold", 13)
        c.drawString(20 * mm, height - 15 * mm, "ASSETPASS")
        c.setFont("Helvetica", 7.5)
        c.setFillColor(MUTED)
        c.drawString(20 * mm, height - 19.5 * mm, "TESTING LIBRARY  /  " + doc_label.upper())
        c.setFont("Helvetica", 7.5)
        c.drawRightString(width - 20 * mm, height - 15 * mm, asset["reference"])
        c.drawRightString(width - 20 * mm, height - 19.5 * mm, asset["name"][:58])
        c.setStrokeColor(LINE)
        c.setLineWidth(0.6)
        c.line(20 * mm, height - 30 * mm, width - 20 * mm, height - 30 * mm)
        c.setFillColor(MUTED)
        c.setFont("Helvetica", 7)
        c.drawString(20 * mm, 14 * mm, doc_id + "  /  sample record for interface testing")
        c.drawRightString(width - 20 * mm, 14 * mm, "page %d" % d.page)
        c.restoreState()

    return draw


def build_pdf(asset, document, path):
    st = styles()
    doc_id = "%s/%s" % (asset["reference"], document["file"].replace(".pdf", "").upper())
    doc = SimpleDocTemplate(
        path, pagesize=A4, leftMargin=20 * mm, rightMargin=20 * mm,
        topMargin=36 * mm, bottomMargin=24 * mm,
        title="%s - %s" % (asset["name"], document["name"]), author="AssetPass Testing Library",
        subject=document["name"],
    )
    flow = [
        Paragraph("TESTING LIBRARY RECORD", st["eyebrow"]),
        Paragraph(document["name"], st["title"]),
        Paragraph("%s  /  %s" % (asset["name"], asset["reference"]), st["subtitle"]),
    ]

    meta = [
        ["Asset reference", asset["reference"], "Category", asset["category"]["label"]],
        ["Asset name", asset["name"], "Asset type", asset["assetType"]["label"]],
        ["Manufacturer", asset["manufacturer"] or "n/a", "Model", asset["model"] or "n/a"],
        ["Serial / identifier", asset["serialNumber"], "Year", asset["year"]],
        ["Condition", asset["condition"].capitalize(), "Location",
         "%s, %s" % (asset["location"]["city"], asset["location"]["country"])],
    ]
    meta_table = Table(
        [[Paragraph(str(v), st["cellmuted"] if i % 2 == 0 else st["cell"]) for i, v in enumerate(row)] for row in meta],
        colWidths=[34 * mm, 51 * mm, 32 * mm, 53 * mm],
    )
    meta_table.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
        ("TOPPADDING", (0, 0), (-1, -1), 6),
        ("LINEBELOW", (0, 0), (-1, -2), 0.4, LINE),
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
    ]))
    flow += [meta_table, Spacer(1, 6), Paragraph(document.get("body", document["summary"]), st["body"])]

    if document.get("sections"):
        for heading, rows in document["sections"]:
            body = [[Paragraph(str(a), st["cellmuted"]), Paragraph(str(b), st["cell"])] for a, b in rows]
            table = Table(body, colWidths=[62 * mm, 108 * mm])
            table.setStyle(TableStyle([
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("ROWBACKGROUNDS", (0, 0), (-1, -1), [colors.white, PAPER]),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                ("LEFTPADDING", (0, 0), (-1, -1), 7),
                ("LINEBELOW", (0, 0), (-1, -1), 0.3, LINE),
            ]))
            flow += [KeepTogether([Paragraph(heading, st["h2"]), table])]

    flow += [Spacer(1, 10), Paragraph(document.get("footer", ""), st["note"])]

    doc.build(flow, onFirstPage=header_footer(doc, asset, document["name"], doc_id),
              onLaterPages=header_footer(doc, asset, document["name"], doc_id))


def copy_photos(asset):
    folder = os.path.join(OUT, asset["slug"])
    os.makedirs(folder, exist_ok=True)
    for index, source in enumerate(asset["source"], start=1):
        src = os.path.join(SOURCE, source)
        if not os.path.exists(src):
            raise SystemExit("missing source photo: %s" % src)
        image = Image.open(src).convert("RGB")
        width = 1440
        ratio = width / image.width
        image = image.resize((width, int(round(image.height * ratio))), Image.LANCZOS)
        target = os.path.join(folder, "photo-%d.jpg" % index)
        image.save(target, "JPEG", quality=84, optimize=True, progressive=True)


def build_document(asset, document):
    folder = os.path.join(OUT, asset["slug"])
    build_pdf(asset, document, os.path.join(folder, document["file"]))


def main():
    os.makedirs(OUT, exist_ok=True)
    index = []
    for asset in ASSETS:
        copy_photos(asset)
        for document in asset["documents"]:
            extra = DOC_COPY.get((asset["slug"], document["file"]), {})
            document["body"] = extra.get("body", document["summary"])
            if extra.get("rows"):
                document["sections"] = [("Record details", extra["rows"])]
        for document in asset["documents"]:
            build_document(asset, document)
        manifest = {key: value for key, value in asset.items() if key != "source"}
        manifest["publishedAt"] = date.today().isoformat()
        with open(os.path.join(OUT, asset["slug"], "asset.json"), "w") as handle:
            json.dump(manifest, handle, indent=2, ensure_ascii=False)
            handle.write("\n")
        index.append({
            "slug": asset["slug"],
            "reference": asset["reference"],
            "name": asset["name"],
            "tagline": asset["tagline"],
            "category": asset["category"],
            "assetType": asset["assetType"],
            "location": asset["location"],
            "condition": asset["condition"],
            "manufacturer": asset["manufacturer"],
            "cover": "%s/%s" % (asset["slug"], asset["images"][0]["file"]),
            "photos": len(asset["images"]),
            "documents": len(asset["documents"]),
            "specs": len(asset["specs"]),
        })
    with open(os.path.join(OUT, "index.json"), "w") as handle:
        json.dump({"schema": "assetpass/library@1", "updatedAt": date.today().isoformat(), "assets": index},
                  handle, indent=2, ensure_ascii=False)
        handle.write("\n")
    print("built %d assets into %s" % (len(index), OUT))


if __name__ == "__main__":
    main()
