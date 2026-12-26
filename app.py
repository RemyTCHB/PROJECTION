"""The old Streamlit address. The Projection Tool now lives in `web/`; this page only points there.

It reads nothing: no sheet, no database, no secrets. The old app is in the git history (before 2026-12-26).
"""

import streamlit as st

NEW = "https://tchb-projections.totalchb.com"

st.set_page_config(page_title="Projection Tool · Total Cash Home Buyers", page_icon="assets/logo-mark.png")
_, mid, _ = st.columns([1, 3, 1])
mid.image("assets/logo-full.png", width="stretch")
mid.header("The Projection Tool Has Moved", anchor=False)
mid.write("Costs, revenues and projections are now in the new app. Sign in there with your company Google account.")
mid.link_button("Open The New App", NEW, type="primary", width="stretch")
mid.caption("Please update your bookmark. This page will be switched off.")
