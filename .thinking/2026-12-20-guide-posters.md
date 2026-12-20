## Problem Framing

A hosted guide check returned the video but rejected its poster. The container served public WebP files as generic binary data, which also kept protected WebP files from passing the media filter.

## Approach

Register WebP when the server starts so both public posters and private media have a consistent image type. Keep the existing access, cache and file safety checks in place.

## Outcome

An isolated reproduction with the WebP mapping removed returned a missing private poster before the fix. With the fix, both paths returned the correct image type, conditional reads worked and unsigned requests and SVG files remained blocked.
