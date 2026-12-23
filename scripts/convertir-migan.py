"""Convierte MI-GAN (TorchScript, 512 px) al ONNX que usa la app. No hace falta para compilar la app.

Uso (con torch 2.7, onnx y numpy en un entorno aparte):
  python -I scripts/convertir-migan.py migan.pt public/models/migan.onnx [fp16|int8]

Entrada: 1x4x512x512 = [0,5 - máscara, rgb(-1..1) * (1 - máscara)], máscara 1 = hueco. Salida: rgb -1..1.
Los pesos se guardan comprimidos y se vuelven a float32 al cargar, así corre en wasm sin operaciones especiales.
"""
import os
import sys

import numpy as np
import onnx
import torch
from onnx import TensorProto, helper, numpy_helper


def export(src: str, tmp: str) -> onnx.ModelProto:
    m = torch.jit.load(src, map_location="cpu").eval()
    torch.onnx.export(
        m, (torch.zeros(1, 4, 512, 512),), tmp,
        dynamo=False, opset_version=17, input_names=["input"], output_names=["output"],
    )
    return onnx.load(tmp)


def pack(model: onnx.ModelProto, mode: str) -> onnx.ModelProto:
    g = model.graph
    convs = {n.input[1] for n in g.node if n.op_type == "Conv"}
    keep, pre = [], []
    for t in g.initializer:
        a = numpy_helper.to_array(t)
        if a.dtype != np.float32 or a.size < 64:
            keep.append(t)
            continue
        name = t.name
        if mode == "int8" and name in convs:
            # Un byte por peso, con una escala por canal de salida.
            shape = (-1, *[1] * (a.ndim - 1))
            s = np.abs(a).reshape(a.shape[0], -1).max(1) / 127
            s[s == 0] = 1
            q = np.clip(np.round(a / s.reshape(shape)), -127, 127).astype(np.int8)
            keep += [
                numpy_helper.from_array(q, name + "_q"),
                numpy_helper.from_array(s.astype(np.float32).reshape(shape), name + "_s"),
            ]
            # Cast + Mul (y no DequantizeLinear): ORT los resuelve una sola vez, al cargar.
            pre.append(helper.make_node("Cast", [name + "_q"], [name + "_f"], to=TensorProto.FLOAT))
            pre.append(helper.make_node("Mul", [name + "_f", name + "_s"], [name]))
        else:
            assert np.abs(a).max() < 65000
            keep.append(numpy_helper.from_array(a.astype(np.float16), name + "_h"))
            pre.append(helper.make_node("Cast", [name + "_h"], [name], to=TensorProto.FLOAT))
    del g.initializer[:]
    g.initializer.extend(keep)
    nodes = pre + list(g.node)
    del g.node[:]
    g.node.extend(nodes)
    onnx.checker.check_model(model)
    return model


if __name__ == "__main__":
    src, dst, *rest = sys.argv[1:]
    onnx.save(pack(export(src, dst + ".tmp"), rest[0] if rest else "int8"), dst)
    os.remove(dst + ".tmp")
