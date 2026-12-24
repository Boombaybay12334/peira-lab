"""Send numbers from your training loop to the Lab's training view. Needs nothing installed.

    from peira_track import log, watch
    log(step, loss=loss.item())        # any numbers you like
    watch(model)                       # PyTorch: also records how big the gradients are, per layer
Outside the Lab these do nothing."""
import json, os, time

_path = os.environ.get("PEIRA_METRICS")
_model = None


def log(step=None, **numbers):
    if not _path:
        return
    if _model is not None:
        g = {}
        for name, p in _model.named_parameters():
            if p.grad is not None:
                g[name] = float(p.grad.detach().norm())
        if g:
            numbers["grad"] = g
    row = {"t": time.time(), "step": step}
    for k, v in numbers.items():
        try:
            row[k] = v if isinstance(v, dict) else float(v)
        except (TypeError, ValueError):
            row[k] = str(v)[:80]
    with open(_path, "a") as f:
        f.write(json.dumps(row) + "\n")


def watch(model):
    global _model
    _model = model
    return model
