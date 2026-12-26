# convert.py <realesr-animevideov3.pth> <out.onnx>
# Turns the Real-ESRGAN "anime video v3" weights (SRVGGNetCompact: 3->64, 16 x (conv 64->64 + PReLU), ->48, pixel shuffle x4,
# plus the input enlarged x4 by nearest neighbour) into an ONNX file that onnxruntime can run on the CPU. PyTorch is not needed.
# The weights file is read with an unpickler that accepts only the three names such a file uses and builds numpy arrays,
# so nothing in the file is executed.
# Weights: https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/realesr-animevideov3.pth (BSD-3-Clause project)
import collections
import pickle
import sys
import zipfile

import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper

src, dst = sys.argv[1], sys.argv[2]
z = zipfile.ZipFile(src)
pkl = [n for n in z.namelist() if n.endswith('data.pkl')][0]
root = pkl[: -len('data.pkl')]


class FloatStorage:  # marker for 32-bit float data
    pass


def rebuild(storage, offset, size, stride, *rest):
    n = int(np.prod(size)) if len(size) else 1
    expect = tuple(int(np.prod(size[i + 1:])) for i in range(len(size)))
    assert tuple(stride) == expect, 'tensor is not stored contiguously'
    return storage[offset:offset + n].reshape(size).copy()


class Reader(pickle.Unpickler):
    def find_class(self, module, name):
        if (module, name) == ('collections', 'OrderedDict'):
            return collections.OrderedDict
        if (module, name) == ('torch', 'FloatStorage'):
            return FloatStorage
        if (module, name) == ('torch._utils', '_rebuild_tensor_v2'):
            return rebuild
        raise pickle.UnpicklingError('unexpected name in the weights file: %s.%s' % (module, name))

    def persistent_load(self, pid):
        kind, typ, key = pid[0], pid[1], pid[2]
        assert kind == 'storage' and typ is FloatStorage
        return np.frombuffer(z.read(root + 'data/' + str(key)), dtype='<f4')


state = Reader(z.open(pkl)).load()
for k in ('params_ema', 'params'):
    if isinstance(state, dict) and k in state:
        state = state[k]
        break
keys = list(state.keys())
last = max(int(k.split('.')[1]) for k in keys)
assert state['body.0.weight'].shape[1] == 3 and state['body.%d.weight' % last].shape[0] == 48, 'not the x4 SRVGG net'

nodes, inits, cur = [], [], 'x'
for i in range(last + 1):
    w = state['body.%d.weight' % i]
    if w.ndim == 4:  # convolution
        inits += [numpy_helper.from_array(w.astype(np.float32), 'w%d' % i), numpy_helper.from_array(state['body.%d.bias' % i].astype(np.float32), 'b%d' % i)]
        nodes.append(helper.make_node('Conv', [cur, 'w%d' % i, 'b%d' % i], ['c%d' % i], kernel_shape=[3, 3], pads=[1, 1, 1, 1]))
        cur = 'c%d' % i
    else:  # PReLU, one slope per channel
        inits.append(numpy_helper.from_array(w.astype(np.float32).reshape(-1, 1, 1), 'a%d' % i))
        nodes.append(helper.make_node('PRelu', [cur, 'a%d' % i], ['p%d' % i]))
        cur = 'p%d' % i
inits += [numpy_helper.from_array(np.array([], dtype=np.float32), 'roi'), numpy_helper.from_array(np.array([1, 1, 4, 4], dtype=np.float32), 'scales')]
nodes += [
    helper.make_node('DepthToSpace', [cur], ['shuffled'], blocksize=4, mode='CRD'),
    helper.make_node('Resize', ['x', 'roi', 'scales'], ['base'], mode='nearest', coordinate_transformation_mode='asymmetric', nearest_mode='floor'),
    helper.make_node('Add', ['shuffled', 'base'], ['y']),
]
graph = helper.make_graph(nodes, 'srvgg_x4', [helper.make_tensor_value_info('x', TensorProto.FLOAT, [1, 3, 'h', 'w'])],
                          [helper.make_tensor_value_info('y', TensorProto.FLOAT, [1, 3, 'H', 'W'])], inits)
model = helper.make_model(graph, opset_imports=[helper.make_opsetid('', 13)])
model.ir_version = 8
onnx.checker.check_model(model)
onnx.save(model, dst)
print('layers', last + 1, 'convs', sum(1 for k in keys if k.endswith('.bias')), 'params', sum(int(v.size) for v in state.values()), '->', dst)
