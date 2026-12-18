from __future__ import annotations

import ctypes
import json
import os
import queue
import sys
import threading
import tkinter as tk
from tkinter import filedialog, messagebox, ttk

# Ensure workspace root is importable when launched via `python letter_generator\app.py`
_CURRENT_DIR = os.path.dirname(os.path.abspath(__file__))
_ROOT_DIR = os.path.dirname(_CURRENT_DIR)
if _ROOT_DIR not in sys.path:
    sys.path.insert(0, _ROOT_DIR)

from letter_generator.core import (
    CYLINDER_TYPES,
    DEFAULT_OUTPUT_DIR,
    DEFAULT_SOURCE_PATH,
    DEFAULT_TEMPLATE_PATH,
    AllocationRecord,
    LoadedWorkbookData,
    format_thai_month,
    generate_documents,
    load_workbook_data,
    resolve_target_dir,
)

SETTINGS_PATH = os.path.join(_CURRENT_DIR, "settings.json")


def _enable_high_dpi() -> None:
    try:
        ctypes.windll.shcore.SetProcessDpiAwareness(1)
    except Exception:
        try:
            ctypes.windll.user32.SetProcessDPIAware()
        except Exception:
            pass


class LetterGeneratorApp:
    def __init__(self, root: tk.Tk) -> None:
        self.root = root
        self.root.title("ระบบสร้างหนังสือแจ้งผู้แทนจำหน่ายฯ จัดสรรมัดจำถังใหม่ทดแทนถังทำลาย")
        self.root.geometry("1220x820")
        self.root.minsize(1020, 700)

        self.loaded_data: LoadedWorkbookData | None = None
        self.filtered_records: list[AllocationRecord] = []
        self.selected_keys: set[int] = set()
        self.row_status: dict[int, str] = {}
        self.record_by_iid: dict[str, AllocationRecord] = {}
        self.iid_by_row_index: dict[int, str] = {}

        self.ui_queue: queue.Queue[tuple] = queue.Queue()
        self.worker_thread: threading.Thread | None = None
        self.cancel_event = threading.Event()
        self.is_running = False

        settings = self._load_settings()
        self.source_var = tk.StringVar(value=settings.get("source_path", DEFAULT_SOURCE_PATH))
        self.template_var = tk.StringVar(value=settings.get("template_path", DEFAULT_TEMPLATE_PATH))
        self.output_dir_var = tk.StringVar(value=settings.get("output_dir", DEFAULT_OUTPUT_DIR))
        self.export_excel_var = tk.BooleanVar(value=settings.get("export_excel", True))
        self.export_pdf_var = tk.BooleanVar(value=settings.get("export_pdf", True))
        self.group_by_month_var = tk.BooleanVar(value=settings.get("group_by_month", False))

        self.month_filter_var = tk.StringVar(value="")
        self.zone_filter_var = tk.StringVar(value="ทั้งหมด")
        self.search_var = tk.StringVar(value="")
        self.t7_info_var = tk.StringVar(value="กำลังเตรียมโหลดข้อมูล...")
        self.selection_summary_var = tk.StringVar(value="เลือกอยู่ 0 รายการ")
        self.progress_text_var = tk.StringVar(value="พร้อมทำงาน")
        self.month_warning_var = tk.StringVar(value="")

        self.month_label_to_ym: dict[str, tuple[int, int] | None] = {}

        self._setup_styles()
        self._build_ui()
        self._bind_events()

        self.root.after(100, self._poll_queue)
        self.root.after(150, self.reload_data)

    def _load_settings(self) -> dict:
        if os.path.isfile(SETTINGS_PATH):
            try:
                with open(SETTINGS_PATH, "r", encoding="utf-8") as f:
                    return json.load(f)
            except Exception:
                return {}
        return {}

    def _save_settings(self) -> None:
        payload = {
            "source_path": self.source_var.get().strip(),
            "template_path": self.template_var.get().strip(),
            "output_dir": self.output_dir_var.get().strip(),
            "export_excel": bool(self.export_excel_var.get()),
            "export_pdf": bool(self.export_pdf_var.get()),
            "group_by_month": bool(self.group_by_month_var.get()),
        }
        try:
            with open(SETTINGS_PATH, "w", encoding="utf-8") as f:
                json.dump(payload, f, ensure_ascii=False, indent=2)
        except Exception:
            pass

    def _setup_styles(self) -> None:
        self.root.configure(bg="#F1F5F9")
        style = ttk.Style()
        try:
            style.theme_use("clam")
        except Exception:
            pass

        base_font = ("Leelawadee UI", 10)
        bold_font = ("Leelawadee UI", 10, "bold")
        header_font = ("Leelawadee UI", 13, "bold")

        style.configure(".", font=base_font, background="#F1F5F9", foreground="#0F172A")
        style.configure("Card.TFrame", background="#FFFFFF", relief="flat")
        style.configure("Card.TLabelframe", background="#FFFFFF", borderwidth=1, relief="solid")
        style.configure("Card.TLabelframe.Label", background="#FFFFFF", foreground="#0B4F6C", font=bold_font)
        style.configure("Header.TLabel", background="#0B4F6C", foreground="#FFFFFF", font=header_font)
        style.configure("SubHeader.TLabel", background="#0B4F6C", foreground="#CBD5E1", font=("Leelawadee UI", 9))
        style.configure("White.TLabel", background="#FFFFFF", foreground="#0F172A", font=base_font)
        style.configure("Muted.TLabel", background="#FFFFFF", foreground="#475569", font=("Leelawadee UI", 9))
        style.configure("Warn.TLabel", background="#FFFFFF", foreground="#B45309", font=("Leelawadee UI", 9, "bold"))
        style.configure("White.TCheckbutton", background="#FFFFFF", foreground="#0F172A", font=base_font)

        style.configure(
            "Primary.TButton",
            font=bold_font,
            background="#0B4F6C",
            foreground="#FFFFFF",
            padding=(14, 7),
            borderwidth=0,
        )
        style.map(
            "Primary.TButton",
            background=[("disabled", "#94A3B8"), ("active", "#093E54")],
            foreground=[("disabled", "#E2E8F0")],
        )

        style.configure(
            "Secondary.TButton",
            font=base_font,
            background="#E2E8F0",
            foreground="#0F172A",
            padding=(10, 5),
            borderwidth=0,
        )
        style.map("Secondary.TButton", background=[("active", "#CBD5E1")])

        style.configure(
            "Danger.TButton",
            font=base_font,
            background="#DC2626",
            foreground="#FFFFFF",
            padding=(10, 5),
            borderwidth=0,
        )
        style.map(
            "Danger.TButton",
            background=[("disabled", "#FCA5A5"), ("active", "#B91C1C")],
        )

        style.configure(
            "Treeview",
            font=base_font,
            rowheight=28,
            background="#FFFFFF",
            fieldbackground="#FFFFFF",
            foreground="#0F172A",
        )
        style.configure(
            "Treeview.Heading",
            font=bold_font,
            background="#E2E8F0",
            foreground="#0F172A",
            relief="flat",
        )
        style.map("Treeview", background=[("selected", "#DBEAFE")], foreground=[("selected", "#0F172A")])

    def _build_ui(self) -> None:
        # Top banner
        banner = tk.Frame(self.root, bg="#0B4F6C", padx=16, pady=10)
        banner.pack(fill="x")
        ttk.Label(
            banner,
            text="ระบบสร้างหนังสือแจ้งผู้แทนจำหน่ายฯ จัดสรรมัดจำถังใหม่ทดแทนถังทำลาย",
            style="Header.TLabel",
        ).pack(anchor="w")
        ttk.Label(
            banner,
            text="เลือกข้อมูลจากตาราง AlloTable เพื่อสร้างไฟล์ Excel (.xlsx) และ PDF (.pdf) จากแบบฟอร์ม Template",
            style="SubHeader.TLabel",
        ).pack(anchor="w")

        container = tk.Frame(self.root, bg="#F1F5F9", padx=12, pady=10)
        container.pack(fill="both", expand=True)

        # 1. File paths section
        paths_frame = ttk.LabelFrame(container, text=" 1. ไฟล์ข้อมูลและโฟลเดอร์ปลายทาง ", style="Card.TLabelframe", padding=10)
        paths_frame.pack(fill="x", pady=(0, 8))
        paths_frame.columnconfigure(1, weight=1)

        self._add_path_row(paths_frame, 0, "ไฟล์ข้อมูลหลัก (.xlsx):", self.source_var, self._browse_source)
        self._add_path_row(paths_frame, 1, "ไฟล์ Template (.xlsx):", self.template_var, self._browse_template)
        self._add_path_row(
            paths_frame,
            2,
            "โฟลเดอร์ปลายทาง:",
            self.output_dir_var,
            self._browse_output_dir,
            extra_btn=("เปิดโฟลเดอร์", self._open_output_dir),
        )

        info_row = tk.Frame(paths_frame, bg="#FFFFFF")
        info_row.grid(row=3, column=0, columnspan=4, sticky="ew", pady=(6, 0))
        ttk.Label(info_row, textvariable=self.t7_info_var, style="Muted.TLabel").pack(side="left")
        self.reload_btn = ttk.Button(info_row, text="โหลดข้อมูลใหม่", style="Secondary.TButton", command=self.reload_data)
        self.reload_btn.pack(side="right")

        # 2. Filter & Options bar
        filter_frame = ttk.LabelFrame(container, text=" 2. ตัวกรองและตัวเลือกการสร้างไฟล์ ", style="Card.TLabelframe", padding=10)
        filter_frame.pack(fill="x", pady=(0, 8))

        row1 = tk.Frame(filter_frame, bg="#FFFFFF")
        row1.pack(fill="x")

        ttk.Label(row1, text="รอบจัดสรร:", style="White.TLabel").pack(side="left", padx=(0, 6))
        self.month_combo = ttk.Combobox(row1, textvariable=self.month_filter_var, state="readonly", width=18)
        self.month_combo.pack(side="left", padx=(0, 14))

        ttk.Label(row1, text="เขตขาย:", style="White.TLabel").pack(side="left", padx=(0, 6))
        self.zone_combo = ttk.Combobox(row1, textvariable=self.zone_filter_var, state="readonly", width=14)
        self.zone_combo.pack(side="left", padx=(0, 14))

        ttk.Label(row1, text="ค้นหา (ชื่อ / ลำดับคืน / Ship-to):", style="White.TLabel").pack(side="left", padx=(0, 6))
        self.search_entry = ttk.Entry(row1, textvariable=self.search_var, width=28)
        self.search_entry.pack(side="left", fill="x", expand=True, padx=(0, 10))

        ttk.Button(row1, text="เลือกทั้งหมดที่แสดง", style="Secondary.TButton", command=self.select_all_visible).pack(
            side="left", padx=(0, 6)
        )
        ttk.Button(row1, text="ยกเลิกทั้งหมด", style="Secondary.TButton", command=self.clear_selection).pack(side="left")

        row2 = tk.Frame(filter_frame, bg="#FFFFFF")
        row2.pack(fill="x", pady=(8, 0))

        ttk.Checkbutton(
            row2,
            text="สร้างไฟล์ Excel (.xlsx)",
            variable=self.export_excel_var,
            style="White.TCheckbutton",
            command=self._save_settings,
        ).pack(side="left", padx=(0, 14))
        ttk.Checkbutton(
            row2,
            text="แปลงไฟล์ PDF (.pdf)",
            variable=self.export_pdf_var,
            style="White.TCheckbutton",
            command=self._save_settings,
        ).pack(side="left", padx=(0, 14))
        ttk.Checkbutton(
            row2,
            text="จัดเก็บในโฟลเดอร์ย่อยตามเดือน (เช่น ธันวาคม2569)",
            variable=self.group_by_month_var,
            style="White.TCheckbutton",
            command=self._on_group_option_changed,
        ).pack(side="left", padx=(0, 14))
        ttk.Label(row2, textvariable=self.month_warning_var, style="Warn.TLabel").pack(side="right")

        # 3. Main split: table + preview
        paned = ttk.PanedWindow(container, orient="vertical")
        paned.pack(fill="both", expand=True, pady=(0, 8))

        table_card = ttk.LabelFrame(paned, text=" 3. รายการผู้แทนจำหน่าย (คลิกเพื่อเลือก/ดูตัวอย่าง หรือกด Space เพื่อติ๊กเลือก) ", style="Card.TLabelframe", padding=8)
        paned.add(table_card, weight=3)

        cols = ("pick", "seq", "round", "zone", "dealer", "ret_total", "allo_total", "manager", "status")
        self.tree = ttk.Treeview(table_card, columns=cols, show="headings", selectmode="browse")

        headings = {
            "pick": ("เลือก", 58, "center"),
            "seq": ("ลำดับคืน", 82, "center"),
            "round": ("รอบจัดสรร", 125, "center"),
            "zone": ("เขตขาย", 88, "center"),
            "dealer": ("ชื่อผู้แทนจำหน่าย", 270, "w"),
            "ret_total": ("รวมคืน", 85, "e"),
            "allo_total": ("รวมจัดสรร", 90, "e"),
            "manager": ("ผู้จัดการเขตการขาย", 210, "w"),
            "status": ("สถานะไฟล์", 145, "center"),
        }
        for col, (title, width, anchor) in headings.items():
            self.tree.heading(col, text=title)
            self.tree.column(col, width=width, anchor=anchor, stretch=(col in ("dealer", "manager")))

        self.tree.tag_configure("checked", background="#EFF6FF")
        self.tree.tag_configure("done", background="#ECFDF5")
        self.tree.tag_configure("error", background="#FEF2F2")

        vsb = ttk.Scrollbar(table_card, orient="vertical", command=self.tree.yview)
        self.tree.configure(yscrollcommand=vsb.set)
        self.tree.pack(side="left", fill="both", expand=True)
        vsb.pack(side="right", fill="y")

        # Preview card
        preview_card = ttk.LabelFrame(paned, text=" ตัวอย่างข้อมูลที่จะบันทึกลงแบบฟอร์ม ", style="Card.TLabelframe", padding=10)
        paned.add(preview_card, weight=1)

        self.preview_header_var = tk.StringVar(value="คลิกเลือกแถวในตารางเพื่อดูรายละเอียด")
        self.preview_file_var = tk.StringVar(value="")
        ttk.Label(preview_card, textvariable=self.preview_header_var, style="White.TLabel").pack(anchor="w")
        ttk.Label(preview_card, textvariable=self.preview_file_var, style="Muted.TLabel").pack(anchor="w", pady=(2, 6))

        preview_cols = ["label"] + CYLINDER_TYPES + ["Total"]
        self.preview_tree = ttk.Treeview(preview_card, columns=preview_cols, show="headings", height=3)
        self.preview_tree.heading("label", text="รายการ")
        self.preview_tree.column("label", width=210, anchor="w")
        for c in CYLINDER_TYPES + ["Total"]:
            self.preview_tree.heading(c, text=c)
            self.preview_tree.column(c, width=85, anchor="center")
        self.preview_tree.pack(fill="x")

        # 4. Bottom footer: progress + generate button
        footer = tk.Frame(container, bg="#FFFFFF", padx=12, pady=10, highlightthickness=1, highlightbackground="#CBD5E1")
        footer.pack(fill="x")

        left_foot = tk.Frame(footer, bg="#FFFFFF")
        left_foot.pack(side="left", fill="x", expand=True)

        top_foot = tk.Frame(left_foot, bg="#FFFFFF")
        top_foot.pack(fill="x")
        ttk.Label(top_foot, textvariable=self.selection_summary_var, style="White.TLabel").pack(side="left")
        ttk.Label(top_foot, textvariable=self.progress_text_var, style="Muted.TLabel").pack(side="right", padx=(0, 12))

        self.progress_bar = ttk.Progressbar(left_foot, mode="determinate", maximum=100)
        self.progress_bar.pack(fill="x", pady=(6, 0), padx=(0, 12))

        right_foot = tk.Frame(footer, bg="#FFFFFF")
        right_foot.pack(side="right")

        self.cancel_btn = ttk.Button(
            right_foot,
            text="ยกเลิก",
            style="Danger.TButton",
            command=self._cancel_generation,
            state="disabled",
        )
        self.cancel_btn.pack(side="left", padx=(0, 8))

        self.generate_btn = ttk.Button(
            right_foot,
            text="สร้างไฟล์ที่เลือก (0 รายการ)",
            style="Primary.TButton",
            command=self._start_generation,
        )
        self.generate_btn.pack(side="left")

    def _add_path_row(
        self,
        parent: ttk.LabelFrame,
        row: int,
        label: str,
        var: tk.StringVar,
        browse_cmd,
        extra_btn: tuple[str, object] | None = None,
    ) -> None:
        ttk.Label(parent, text=label, style="White.TLabel").grid(row=row, column=0, sticky="w", padx=(0, 8), pady=3)
        entry = ttk.Entry(parent, textvariable=var)
        entry.grid(row=row, column=1, sticky="ew", padx=(0, 6), pady=3)
        ttk.Button(parent, text="เลือก...", style="Secondary.TButton", command=browse_cmd).grid(
            row=row, column=2, sticky="e", pady=3
        )
        if extra_btn:
            ttk.Button(parent, text=extra_btn[0], style="Secondary.TButton", command=extra_btn[1]).grid(
                row=row, column=3, sticky="e", padx=(6, 0), pady=3
            )

    def _bind_events(self) -> None:
        self.month_combo.bind("<<ComboboxSelected>>", lambda _e: self._apply_filters())
        self.zone_combo.bind("<<ComboboxSelected>>", lambda _e: self._apply_filters())
        self.search_var.trace_add("write", lambda *_args: self._apply_filters())
        self.tree.bind("<Button-1>", self._on_tree_click)
        self.tree.bind("<Double-1>", self._on_tree_double_click)
        self.tree.bind("<space>", self._on_tree_space)
        self.tree.bind("<<TreeviewSelect>>", self._on_tree_select)

    def _browse_source(self) -> None:
        path = filedialog.askopenfilename(
            title="เลือกไฟล์ข้อมูลหลัก (DamagedCylinderProjectData.xlsx)",
            filetypes=[("Excel files", "*.xlsx *.xlsm"), ("All files", "*.*")],
        )
        if path:
            self.source_var.set(path)
            self._save_settings()
            self.reload_data()

    def _browse_template(self) -> None:
        path = filedialog.askopenfilename(
            title="เลือกไฟล์ Template",
            filetypes=[("Excel files", "*.xlsx"), ("All files", "*.*")],
        )
        if path:
            self.template_var.set(path)
            self._save_settings()
            self.reload_data()

    def _browse_output_dir(self) -> None:
        path = filedialog.askdirectory(title="เลือกโฟลเดอร์ปลายทางสำหรับบันทึกไฟล์")
        if path:
            self.output_dir_var.set(path)
            self._save_settings()
            self._refresh_tree_statuses()

    def _open_output_dir(self) -> None:
        out_dir = self.output_dir_var.get().strip()
        if not out_dir:
            return
        if not os.path.isdir(out_dir):
            messagebox.showwarning("ไม่พบโฟลเดอร์", f"ยังไม่มีโฟลเดอร์:\n{out_dir}")
            return
        os.startfile(out_dir)

    def _on_group_option_changed(self) -> None:
        self._save_settings()
        self._refresh_tree_statuses()
        self._update_preview_from_selection()

    def reload_data(self) -> None:
        if self.is_running:
            return
        src = self.source_var.get().strip()
        tpl = self.template_var.get().strip()
        try:
            data = load_workbook_data(src, tpl)
        except Exception as exc:
            self.t7_info_var.set(f"โหลดข้อมูลไม่สำเร็จ: {exc}")
            messagebox.showerror("ไม่สามารถโหลดข้อมูลได้", str(exc))
            return

        self.loaded_data = data
        self.selected_keys.clear()
        self.row_status.clear()

        t7_str = data.template_t7.strftime("%Y-%m-%d") if data.template_t7 else "-"
        t7_thai = format_thai_month(data.template_ym)
        self.t7_info_var.set(
            f"วันที่ T7 ใน Template: {t7_str} ({t7_thai}) | พบข้อมูลทั้งหมดใน AlloTable: {len(data.records)} รายการ"
        )

        # Populate month combobox
        self.month_label_to_ym = {"ทั้งหมด": None}
        month_labels = []
        default_label = "ทั้งหมด"
        for ym, label in data.available_months:
            self.month_label_to_ym[label] = ym
            month_labels.append(label)
            if ym == data.template_ym:
                default_label = label
        month_labels.append("ทั้งหมด")

        self.month_combo["values"] = month_labels
        self.month_filter_var.set(default_label)

        # Populate zone combobox
        self.zone_combo["values"] = ["ทั้งหมด"] + data.available_zones
        self.zone_filter_var.set("ทั้งหมด")

        self._apply_filters()

        if data.missing_managers:
            messagebox.showwarning(
                "พบเขตขายที่ไม่มีชื่อผู้จัดการในตาราง AM",
                "เขตขายต่อไปนี้ไม่พบในชีต DropDown ตาราง AM:\n- " + "\n- ".join(data.missing_managers),
            )

    def _apply_filters(self) -> None:
        if not self.loaded_data:
            return

        chosen_month_label = self.month_filter_var.get()
        chosen_ym = self.month_label_to_ym.get(chosen_month_label)
        chosen_zone = self.zone_filter_var.get()
        keyword = self.search_var.get().strip().lower()

        if chosen_ym is not None and self.loaded_data.template_ym and chosen_ym != self.loaded_data.template_ym:
            self.month_warning_var.set(
                f"หมายเหตุ: เดือนที่เลือก ({chosen_month_label}) ต่างจากเดือน T7 ใน Template ({format_thai_month(self.loaded_data.template_ym)})"
            )
        else:
            self.month_warning_var.set("")

        filtered: list[AllocationRecord] = []
        for rec in self.loaded_data.records:
            if chosen_ym is not None and rec.round_ym != chosen_ym:
                continue
            if chosen_zone and chosen_zone != "ทั้งหมด" and rec.zone != chosen_zone:
                continue
            if keyword:
                haystack = f"{rec.seq} {rec.dealer} {rec.zone} {rec.ship_to} {rec.manager}".lower()
                if keyword not in haystack:
                    continue
            filtered.append(rec)

        self.filtered_records = filtered
        self._render_tree()

    def _compute_existing_status(self, rec: AllocationRecord) -> str:
        if rec.row_index in self.row_status:
            return self.row_status[rec.row_index]
        out_dir = self.output_dir_var.get().strip()
        if not out_dir:
            return "รอสร้าง"
        target_dir = resolve_target_dir(out_dir, rec, bool(self.group_by_month_var.get()))
        has_xlsx = os.path.isfile(os.path.join(target_dir, rec.base_filename + ".xlsx"))
        has_pdf = os.path.isfile(os.path.join(target_dir, rec.base_filename + ".pdf"))
        if has_xlsx and has_pdf:
            return "มีไฟล์แล้ว (XLSX+PDF)"
        if has_xlsx:
            return "มีไฟล์แล้ว (XLSX)"
        if has_pdf:
            return "มีไฟล์แล้ว (PDF)"
        return "รอสร้าง"

    def _render_tree(self) -> None:
        self.tree.delete(*self.tree.get_children())
        self.record_by_iid.clear()
        self.iid_by_row_index.clear()

        for rec in self.filtered_records:
            checked = rec.row_index in self.selected_keys
            mark = "☑" if checked else "☐"
            status_text = self._compute_existing_status(rec)
            tag = ()
            if status_text.startswith("สำเร็จ"):
                tag = ("done",)
            elif status_text.startswith("ผิดพลาด"):
                tag = ("error",)
            elif checked:
                tag = ("checked",)

            iid = self.tree.insert(
                "",
                "end",
                values=(
                    mark,
                    rec.seq,
                    rec.round_label,
                    rec.zone,
                    rec.dealer,
                    rec.returned_total,
                    rec.allocated_total,
                    rec.manager,
                    status_text,
                ),
                tags=tag,
            )
            self.record_by_iid[iid] = rec
            self.iid_by_row_index[rec.row_index] = iid

        if self.filtered_records:
            first_iid = self.iid_by_row_index[self.filtered_records[0].row_index]
            self.tree.selection_set(first_iid)
            self.tree.focus(first_iid)
            self._show_preview(self.filtered_records[0])
        else:
            self._show_preview(None)

        self._update_selection_summary()

    def _refresh_tree_statuses(self) -> None:
        for iid, rec in self.record_by_iid.items():
            status_text = self._compute_existing_status(rec)
            vals = list(self.tree.item(iid, "values"))
            vals[8] = status_text
            self.tree.item(iid, values=vals)

    def _toggle_row_by_iid(self, iid: str) -> None:
        if self.is_running or iid not in self.record_by_iid:
            return
        rec = self.record_by_iid[iid]
        if rec.row_index in self.selected_keys:
            self.selected_keys.remove(rec.row_index)
            checked = False
        else:
            self.selected_keys.add(rec.row_index)
            checked = True

        vals = list(self.tree.item(iid, "values"))
        vals[0] = "☑" if checked else "☐"
        status_text = vals[8]
        tag = ("done",) if str(status_text).startswith("สำเร็จ") else (("checked",) if checked else ())
        self.tree.item(iid, values=vals, tags=tag)
        self._update_selection_summary()

    def _on_tree_click(self, event: tk.Event) -> None:
        region = self.tree.identify("region", event.x, event.y)
        if region != "cell":
            return
        col = self.tree.identify_column(event.x)
        iid = self.tree.identify_row(event.y)
        if iid and col == "#1":
            self._toggle_row_by_iid(iid)

    def _on_tree_double_click(self, event: tk.Event) -> None:
        iid = self.tree.identify_row(event.y)
        if iid:
            self._toggle_row_by_iid(iid)

    def _on_tree_space(self, _event: tk.Event) -> None:
        sel = self.tree.selection()
        if sel:
            self._toggle_row_by_iid(sel[0])

    def _on_tree_select(self, _event: tk.Event) -> None:
        self._update_preview_from_selection()

    def _update_preview_from_selection(self) -> None:
        sel = self.tree.selection()
        if not sel:
            self._show_preview(None)
            return
        rec = self.record_by_iid.get(sel[0])
        self._show_preview(rec)

    def _show_preview(self, rec: AllocationRecord | None) -> None:
        self.preview_tree.delete(*self.preview_tree.get_children())
        if rec is None:
            self.preview_header_var.set("ไม่พบรายการที่แสดง")
            self.preview_file_var.set("")
            return

        self.preview_header_var.set(
            f"C6: เรียน : ผู้แทนจำหน่ายฯ {rec.dealer}    |    J23: {rec.manager or '-'}    |    J24: ผู้จัดการเขตการขาย {rec.zone}"
        )
        target_dir = resolve_target_dir(
            self.output_dir_var.get().strip(),
            rec,
            bool(self.group_by_month_var.get()),
        )
        self.preview_file_var.set(f"ชื่อไฟล์: {rec.base_filename}.xlsx / .pdf  (ปลายทาง: {target_dir})")

        self.preview_tree.insert("", "end", values=["จำนวนถังที่คืน (K14:R14)", *rec.returned, rec.returned_total])
        self.preview_tree.insert("", "end", values=["ได้รับจัดสรร (K15:R15)", *rec.allocated, rec.allocated_total])
        rem_display = [v if v != 0 else "-" for v in rec.remaining]
        rem_total_display = rec.remaining_total if rec.remaining_total != 0 else "-"
        self.preview_tree.insert("", "end", values=["คงเหลือรอจัดสรร (K18:R18)", *rem_display, rem_total_display])

    def select_all_visible(self) -> None:
        if self.is_running:
            return
        for rec in self.filtered_records:
            self.selected_keys.add(rec.row_index)
        self._render_tree()

    def clear_selection(self) -> None:
        if self.is_running:
            return
        for rec in self.filtered_records:
            self.selected_keys.discard(rec.row_index)
        self._render_tree()

    def _get_selected_records(self) -> list[AllocationRecord]:
        if not self.loaded_data:
            return []
        return [rec for rec in self.loaded_data.records if rec.row_index in self.selected_keys]

    def _update_selection_summary(self) -> None:
        selected_count = len(self._get_selected_records())
        visible_count = len(self.filtered_records)
        self.selection_summary_var.set(f"เลือกอยู่ {selected_count} รายการ (แสดง {visible_count} รายการ)")
        self.generate_btn.configure(text=f"สร้างไฟล์ที่เลือก ({selected_count} รายการ)")

    def _set_running_state(self, running: bool) -> None:
        self.is_running = running
        self.generate_btn.configure(state="disabled" if running else "normal")
        self.reload_btn.configure(state="disabled" if running else "normal")
        self.cancel_btn.configure(state="normal" if running else "disabled")

    def _start_generation(self) -> None:
        if self.is_running:
            return
        selected = self._get_selected_records()
        if not selected:
            messagebox.showinfo("ยังไม่ได้เลือกรายการ", "กรุณาติ๊กเลือกอย่างน้อย 1 รายการก่อนสร้างไฟล์ครับ")
            return

        export_excel = bool(self.export_excel_var.get())
        export_pdf = bool(self.export_pdf_var.get())
        if not export_excel and not export_pdf:
            messagebox.showwarning("ไม่ได้เลือกรูปแบบไฟล์", "กรุณาเลือกอย่างน้อย 1 รูปแบบ (Excel หรือ PDF)")
            return

        template_path = self.template_var.get().strip()
        output_dir = self.output_dir_var.get().strip()
        group_by_month = bool(self.group_by_month_var.get())
        if not output_dir:
            messagebox.showwarning("ไม่ได้ระบุโฟลเดอร์", "กรุณาระบุโฟลเดอร์ปลายทาง")
            return

        self._save_settings()
        self.cancel_event.clear()
        self._set_running_state(True)
        self.progress_bar.configure(maximum=len(selected), value=0)
        self.progress_text_var.set(f"กำลังเริ่มต้น... 0 / {len(selected)}")

        def worker() -> None:
            try:
                def on_progress(done_idx: int, total: int, rec: AllocationRecord, state: str, msg: str) -> None:
                    self.ui_queue.put(("progress", done_idx, total, rec.row_index, rec.dealer, state, msg))

                ok, total, errors = generate_documents(
                    selected,
                    template_path,
                    output_dir,
                    export_excel=export_excel,
                    export_pdf=export_pdf,
                    group_by_month=group_by_month,
                    cancel_check=self.cancel_event.is_set,
                    progress_cb=on_progress,
                )
                self.ui_queue.put(("finished", ok, total, errors, self.cancel_event.is_set()))
            except Exception as exc:
                self.ui_queue.put(("fatal", str(exc)))

        self.worker_thread = threading.Thread(target=worker, daemon=True)
        self.worker_thread.start()

    def _cancel_generation(self) -> None:
        if self.is_running:
            self.cancel_event.set()
            self.progress_text_var.set("กำลังยกเลิก...")

    def _poll_queue(self) -> None:
        try:
            while True:
                item = self.ui_queue.get_nowait()
                kind = item[0]
                if kind == "progress":
                    _, done_idx, total, row_index, dealer, state, msg = item
                    self.progress_bar.configure(value=done_idx)
                    self.progress_text_var.set(f"{done_idx} / {total} — {dealer}: {msg}")
                    self.row_status[row_index] = msg
                    iid = self.iid_by_row_index.get(row_index)
                    if iid and self.tree.exists(iid):
                        vals = list(self.tree.item(iid, "values"))
                        vals[8] = msg
                        tag = ("done",) if state == "done" else (("error",) if state == "error" else ("checked",))
                        self.tree.item(iid, values=vals, tags=tag)
                        self.tree.see(iid)
                elif kind == "finished":
                    _, ok, total, errors, cancelled = item
                    self._set_running_state(False)
                    if cancelled:
                        self.progress_text_var.set(f"ยกเลิกแล้ว (สร้างสำเร็จ {ok} / {total} รายการ)")
                        messagebox.showinfo("ยกเลิกการทำงาน", f"สร้างสำเร็จ {ok} จาก {total} รายการก่อนยกเลิก")
                    elif errors:
                        self.progress_text_var.set(f"เสร็จสิ้น (สำเร็จ {ok}/{total}, ผิดพลาด {len(errors)})")
                        messagebox.showwarning(
                            "เสร็จสิ้นแบบมีข้อผิดพลาด",
                            f"สร้างสำเร็จ {ok} จาก {total} รายการ\n\nข้อผิดพลาด:\n" + "\n".join(errors[:10]),
                        )
                    else:
                        self.progress_text_var.set(f"เสร็จสมบูรณ์ {ok} / {total} รายการ")
                        if messagebox.askyesno(
                            "สร้างไฟล์สำเร็จ",
                            f"สร้างไฟล์สำเร็จทั้งหมด {ok} รายการ\nต้องการเปิดโฟลเดอร์ปลายทางเลยหรือไม่?",
                        ):
                            self._open_output_dir()
                elif kind == "fatal":
                    _, err = item
                    self._set_running_state(False)
                    self.progress_text_var.set(f"เกิดข้อผิดพลาด: {err}")
                    messagebox.showerror("เกิดข้อผิดพลาด", err)
        except queue.Empty:
            pass
        finally:
            self.root.after(100, self._poll_queue)


def main() -> None:
    _enable_high_dpi()
    root = tk.Tk()
    LetterGeneratorApp(root)
    root.mainloop()


if __name__ == "__main__":
    main()
