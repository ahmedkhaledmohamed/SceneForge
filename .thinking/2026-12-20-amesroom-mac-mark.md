# Amesroom Studio Mac header

## Problem Framing

An offscreen check of the SwiftUI workspace showed a blank space where the symbol should appear. The welcome screen also moved the header away from the top edge.

## Approach

Load the packaged symbol through AppKit and pass that image to SwiftUI. Let the welcome panel fill the area below the header so the logo and folder control stay in place.

## Outcome

The symbol rendered beside the name on the welcome screen and in projects at the default and minimum window sizes. The rebuilt preview passed Swift formatting and signature checks.
