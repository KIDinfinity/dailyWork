#!/usr/bin/env python3
"""
Liquibase Changeset Generator Workflow
======================================
This script generates a Liquibase XML changeset file for updating specific fields
in a database table using a delete-then-insert pattern.

Workflow:
1. Connect to the target database
2. For each entry in dataSelect, run a SELECT to find the matching row
3. Verify exactly one row is returned (fail if 0 or >1)
4. Generate a <delete> + <insert> changeset for each row
5. The insert preserves all original columns, replacing only the updateField values
6. Output a Liquibase XML file

Usage:
    python generate_liquibase.py --config config.json

Config JSON format:
{
    "database": "venus_mc",
    "table": "mc_crpd_send_message_config",
    "db_host": "10.22.60.2",
    "db_port": 3306,
    "db_user": "venus_mc",
    "db_password": "...",
    "author": "MDLHK-3692",
    "context": "HK",
    "output_dir": "/Users/226838/Documents/company/project_agent/dailyWork/copilot-output/liquidbase",
    "updateField": {
        "subject": "new subject value"
    },
    "dataSelect": [
        {
            "template_code": "OmneAccConfirmationEmail_CorpPH_Notice_Email"
        }
    ]
}

Or for batch mode with per-row update values:
{
    ...
    "dataSelect": [
        {
            "where": {"template_code": "OmneAccConfirmationEmail_CorpPH_Notice_Email"},
            "updateField": {"subject": "Welcome to FWD Omne – Your Account Is Ready for Registration 歡迎使用 FWD Omne — 開始進行 FWD Omne 帳戶註冊"}
        },
        {
            "where": {"template_code": "OmneAccConfirmationEmail_PI_Notice_Email"},
            "updateField": {"subject": "Welcome to FWD Omne – Your Account Is Ready for Registration"}
        }
    ]
}
"""

import argparse
import json
import os
import sys
import uuid
from datetime import datetime
from xml.dom import minidom
from xml.etree.ElementTree import Element, SubElement, tostring

try:
    import pymysql
except ImportError:
    print("pymysql not installed. Install with: pip install pymysql")
    sys.exit(1)


def connect_db(host, port, user, password, database):
    """Connect to MySQL database (read-only)."""
    conn = pymysql.connect(
        host=host,
        port=port,
        user=user,
        password=password,
        database=database,
        charset='utf8mb4',
        cursorclass=pymysql.cursors.DictCursor,
    )
    return conn


def fetch_row(conn, table, where_clause):
    """
    Fetch a single row from the table matching the where conditions.
    Returns the row as a dict, or raises an error if not exactly one row.
    """
    conditions = []
    values = []
    for col, val in where_clause.items():
        conditions.append(f"`{col}` = %s")
        values.append(val)

    sql = f"SELECT * FROM `{table}` WHERE {' AND '.join(conditions)}"
    print(f"  [SQL] {sql}")
    print(f"  [PARAMS] {values}")

    with conn.cursor() as cursor:
        cursor.execute(sql, values)
        rows = cursor.fetchall()

    if len(rows) == 0:
        raise ValueError(f"No row found in `{table}` with conditions: {where_clause}")
    if len(rows) > 1:
        raise ValueError(
            f"Multiple rows ({len(rows)}) found in `{table}` with conditions: {where_clause}. "
            f"Expected exactly one."
        )

    return rows[0]


def escape_xml_value(value):
    """Escape special XML characters in a value.
    Note: The XML library (ElementTree) will handle &, <, > escaping in attribute values.
    We only need to handle characters that the XML library does NOT escape,
    or pre-escape values that should be literal in the output.
    Since ElementTree escapes &, <, >, ", ' automatically in attributes,
    we should NOT pre-escape them — doing so causes double-escaping.
    """
    if value is None:
        return ""
    return str(value)


def generate_changeset_xml(rows, table_name, update_fields, trans_id, author, context):
    """
    Generate a single <changeSet> element containing delete+insert pairs for all rows.
    All rows share the same trans_id, author, and context.
    
    Args:
        rows: list of (row_dict, update_field_dict) tuples
        table_name: table name
        update_fields: not used directly (each row has its own update_field)
        trans_id: changeset id
        author: author (jiraNo)
        context: liquibase context
    """
    changeset = Element("changeSet", {
        "id": trans_id,
        "author": author,
        "context": context,
    })

    now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    for row, update_field in rows:
        # Delete by primary key (id)
        delete_el = SubElement(changeset, "delete", {"tableName": table_name})
        where_el = SubElement(delete_el, "where")
        where_el.text = f"id = '{row['id']}'"

        # Insert with updated fields
        insert_el = SubElement(changeset, "insert", {"tableName": table_name})

        for col_name, col_value in row.items():
            # Apply update if this field is in update_field
            if col_name in update_field:
                col_value = update_field[col_name]

            # Override trans_id with the new changeset id
            if col_name == "trans_id":
                col_value = trans_id

            # Override modifier with author (jiraNo)
            if col_name == "modifier":
                col_value = author

            # Override gmt_modified with current time
            if col_name == "gmt_modified":
                col_value = now_str

            column_el = SubElement(insert_el, "column", {
                "name": col_name,
                "value": escape_xml_value(col_value),
            })

    return changeset


def build_xml_document(changeset):
    """Build the full Liquibase XML document with a single changeset."""
    root = Element("databaseChangeLog", {
        "xmlns": "http://www.liquibase.org/xml/ns/dbchangelog",
        "xmlns:xsi": "http://www.w3.org/2001/XMLSchema-instance",
        "xsi:schemaLocation": (
            "http://www.liquibase.org/xml/ns/dbchangelog "
            "http://www.liquibase.org/xml/ns/dbchangelog/dbchangelog-3.6.xsd"
        ),
    })

    root.append(changeset)
    return root


def pretty_xml(element):
    """Return a pretty-printed XML string."""
    rough = tostring(element, encoding="unicode")
    reparsed = minidom.parseString(rough)
    return reparsed.toprettyxml(indent="  ", encoding="UTF-8").decode("utf-8")


def generate_trans_id():
    """Generate a unique trans_id / changeset id."""
    now = datetime.now()
    return f"ZZZ{now.strftime('%Y%m%d%H%M%S')}"


def main():
    parser = argparse.ArgumentParser(
        description="Generate Liquibase changeset XML from database rows"
    )
    parser.add_argument(
        "--config",
        required=True,
        help="Path to JSON config file",
    )
    args = parser.parse_args()

    # Load config
    with open(args.config, "r", encoding="utf-8") as f:
        config = json.load(f)

    database = config["database"]
    table = config["table"]
    db_host = config["db_host"]
    db_port = config.get("db_port", 3306)
    db_user = config["db_user"]
    db_password = config["db_password"]
    author = config.get("author", "SYSTEM")
    context = config.get("context", "HK")
    output_dir = config.get("output_dir", os.path.dirname(os.path.abspath(__file__)))
    data_select_list = config["dataSelect"]

    # Global updateField (applied to all rows unless overridden per-row)
    global_update_field = config.get("updateField", {})

    # Connect to database (read-only)
    print(f"Connecting to {db_host}:{db_port}/{database} ...")
    conn = connect_db(db_host, db_port, db_user, db_password, database)
    print("Connected.")

    rows_data = []  # list of (row_dict, update_field_dict) tuples
    trans_id = generate_trans_id()

    try:
        for i, entry in enumerate(data_select_list):
            # Support both flat format and nested format
            if "where" in entry:
                where_clause = entry["where"]
                row_update_field = entry.get("updateField", {})
            else:
                # Flat format: all keys except special ones are where conditions
                where_clause = {k: v for k, v in entry.items() if k not in ("updateField",)}
                row_update_field = entry.get("updateField", {})

            # Merge: per-row updateField overrides global
            effective_update = {**global_update_field, **row_update_field}

            print(f"\n--- Processing row {i+1}/{len(data_select_list)} ---")
            print(f"  WHERE: {where_clause}")
            print(f"  UPDATE fields: {effective_update}")

            # Fetch the row
            row = fetch_row(conn, table, where_clause)
            print(f"  Found row with id={row.get('id', 'N/A')}")

            rows_data.append((row, effective_update))

    finally:
        conn.close()
        print("\nDatabase connection closed.")

    # Generate a single changeset containing all delete+insert pairs
    changeset = generate_changeset_xml(
        rows_data, table, global_update_field, trans_id, author, context
    )

    # Build XML document
    root = build_xml_document(changeset)
    xml_str = pretty_xml(root)

    # Fix the XML declaration (minidom adds 'version="1.0"', we need 'version="1.1"')
    xml_str = xml_str.replace('<?xml version="1.0" encoding="UTF-8"?>',
                               '<?xml version="1.1" encoding="UTF-8" standalone="no"?>')

    # Generate output filename
    date_str = datetime.now().strftime("%Y%m%d")
    output_filename = f"{date_str}-01-insertData-{table}{trans_id}.xml"
    output_path = os.path.join(output_dir, output_filename)

    os.makedirs(output_dir, exist_ok=True)
    with open(output_path, "w", encoding="utf-8") as f:
        f.write(xml_str)

    print(f"\n✅ Liquibase changeset written to: {output_path}")
    print(f"   Changeset ID: {trans_id}")
    print(f"   Rows processed: {len(rows_data)} (all in one changeset)")


if __name__ == "__main__":
    main()
