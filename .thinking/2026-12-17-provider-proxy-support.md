## Problem Framing

A proxy configured on the host prevented the HTTP client from starting. Director could plan scenes locally but failed before sending an image request.

## Approach

Include SOCKS support in the runtime HTTP dependency and use a version that understands the socks5h scheme. Remove the redundant development dependency.

## Outcome

Verified a local proxy handshake and used a local language model to plan two scenes with simulated media responses. The exported video preserved clip order, trims and selective muting after undo and redo. An interrupted poll recovered after restarting the application without a duplicate generation request, and reported costs replaced the estimate.
