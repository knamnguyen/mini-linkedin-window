# Mini LinkedIn Window Chrome Extension

A simple Chrome extension that opens a tiny LinkedIn popup window when clicked.

## Features

- Click the extension icon to open a minimal 100x100 pixel LinkedIn window
- **Auto-scroll for 10 seconds**: Automatically scrolls down to load more LinkedIn posts
- **Auto-click load more buttons**: Finds and clicks "Load more" buttons (`.scaffold-finite-scroll__load-button`)
- **Brings window to focus**: After 10 seconds, brings the window to the front for visibility
- **Returns to top**: Scrolls back to the top of the feed after loading posts
- Uses Chrome's popup window type for optimal behavior

## Installation

1. Open Chrome and navigate to `chrome://extensions/`
2. Enable "Developer mode" in the top right corner
3. Click "Load unpacked" and select this extension folder
4. The extension icon should appear in your Chrome toolbar

## Usage

Simply click the extension icon in your Chrome toolbar. A small LinkedIn window will open at 100x100 pixels.

## Permissions

- `windows`: Required to create new Chrome windows
- `host_permissions` for `https://www.linkedin.com/*`: Allows the extension to open LinkedIn URLs

## Files

- `manifest.json`: Extension configuration
- `background.js`: Service worker that handles the extension icon click
- `content.js`: Content script that handles auto-scrolling and button clicking on LinkedIn
- `hide-scrollbars.css`: CSS file that hides scrollbars on LinkedIn pages
- `icons/`: Extension icons in various sizes (16, 48, 128 pixels)

## Technical Details

- Uses Manifest V3
- Implements Chrome extension service worker architecture
- Creates popup-type windows for optimal small window behavior
