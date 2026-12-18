## Problem Framing

An accepted image request can still finish or incur charges after a worker stops. Automatic generation counted only saved images, so filling missing options could submit the same work again.

## Approach

Count outstanding requests separately for each shot. Show creators when to check job history and let them review a deliberate additional request without losing the earlier recovery record.

## Key Decisions

Expose only counts on the scene. Skip automatic selection and video generation for a shot with no available image and no new request planned. Keep other scenes eligible.

## Outcome

After a simulated provider accepted a request, a worker process stopped. The restarted studio skipped the affected shot, completed a different scene and restored the archived result once. Browser checks also verified cancellation and an additional image request.
