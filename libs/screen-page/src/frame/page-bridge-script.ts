// The script that opens each page's frame. It defines the one global that a page sees, `nixie`, and
// talks to the page around the frame by postMessage. The builder of the document fills in the slot.
export const PAGE_BRIDGE_SCRIPT = `(function () {
  var page = __PAGE__;
  var pictures = page.pictures;
  var sources = page.sources;
  var handlers = [];
  var inputs = page.inputs;
  var inputHandlers = [];
  var reportedKey;
  var reportedHandlers;
  var inputKey = JSON.stringify(inputs);
  var dataHandlers = [];
  var dataRequests = {};
  var dataRequestCount = 0;
  var parentWindow = window.parent;

  // The guards below call only these built-ins, taken before the page's script runs, so a page that
  // replaces a built-in can't change what a guard does.
  var apply = Reflect.apply;
  var defineProperty = Object.defineProperty;
  var getOwnPropertyDescriptor = Object.getOwnPropertyDescriptor;
  var toLowerCase = String.prototype.toLowerCase;
  var indexOf = String.prototype.indexOf;
  var lastIndexOf = String.prototype.lastIndexOf;
  var slice = String.prototype.slice;
  var charAt = String.prototype.charAt;
  var TypeErrorType = TypeError;

  // No content-security policy stops a link element's resource hint: a preconnect opens a
  // connection under connect-src 'none'. A peer connection reaches any server a page names, a frame
  // inside the page would give it a window with none of these guards, and an XSLT transform builds
  // elements by name. The page gets none of them.
  ['RTCPeerConnection', 'webkitRTCPeerConnection', 'mozRTCPeerConnection', 'XSLTProcessor'].forEach(function (name) {
    try {
      delete window[name];
    } catch (error) {}
  });

  // true for the name of a link, frame, object or embed element, with or without a namespace prefix
  function isBlockedName(name) {
    var lower = apply(toLowerCase, name, []);
    var local = apply(slice, lower, [apply(lastIndexOf, lower, [':']) + 1]);
    return local === 'link' || local === 'iframe' || local === 'frame' || local === 'object' || local === 'embed';
  }

  function isNameEnd(character) {
    return character === ' ' || character === '\\t' || character === '\\n' || character === '\\f' ||
      character === '\\r' || character === '/' || character === '>';
  }

  // The markup with each start tag of a blocked element turned into a span. A tag name runs to the
  // first space, slash or closing bracket, as the HTML and XML parsers read it.
  function clean(markup) {
    var text = '' + markup;
    var cleaned = '';
    var copied = 0;
    var start = apply(indexOf, text, ['<']);
    while (start !== -1) {
      var end = start + 1;
      while (end < text.length && !isNameEnd(apply(charAt, text, [end]))) {
        end += 1;
      }
      if (isBlockedName(apply(slice, text, [start + 1, end]))) {
        cleaned += apply(slice, text, [copied, start]) + '<span';
        copied = end;
      }
      start = apply(indexOf, text, ['<', start + 1]);
    }
    return cleaned + apply(slice, text, [copied]);
  }

  function pickName(name) {
    var text = '' + name;
    return isBlockedName(text) ? 'span' : text;
  }

  var createElement = Document.prototype.createElement;
  var createElementNS = Document.prototype.createElementNS;
  var createDocument = DOMImplementation.prototype.createDocument;
  Document.prototype.createElement = function (name, options) {
    return apply(createElement, this, [pickName(name), options]);
  };
  Document.prototype.createElementNS = function (namespace, name, options) {
    return apply(createElementNS, this, [namespace, pickName(name), options]);
  };
  DOMImplementation.prototype.createDocument = function (namespace, name, doctype) {
    return apply(createDocument, this, [namespace, name === null ? '' : pickName(name), doctype]);
  };

  // An element of the page's own may build on a built-in one, whose constructor then makes it by no
  // name.
  if (window.CustomElementRegistry) {
    var define = CustomElementRegistry.prototype.define;
    CustomElementRegistry.prototype.define = function (name, constructor, options) {
      var base = options ? options.extends : undefined;
      if (base === undefined) {
        return apply(define, this, [name, constructor]);
      }
      var text = '' + base;
      if (isBlockedName(text)) {
        throw new TypeErrorType('a page cannot define an element that builds on ' + text);
      }
      return apply(define, this, [name, constructor, { extends: text }]);
    };
  }

  // A page could split a start tag across two writes, which no cleaning of each write sees, so a
  // page can't write into its document.
  function refuseWrite() {
    throw new TypeErrorType('a page cannot write into its document');
  }

  // The document's own policy has the browser ask here before it turns any string into markup or a
  // script. A script in an address would give the frame a new document with none of these guards.
  if (window.trustedTypes) {
    window.trustedTypes.createPolicy('default', {
      createHTML: function (markup) {
        return clean(markup);
      },
      createScript: function (script, type, sink) {
        if (apply(indexOf, '' + sink, ['Location']) === 0) {
          throw new TypeErrorType('a page cannot open a script as an address');
        }
        return script;
      },
      createScriptURL: function () {
        throw new TypeErrorType('a page cannot load a script by its address');
      },
    });
  }

  // Each place that turns a string into markup cleans it first. A browser without trusted types never
  // asks the policy above, so the setters are always wrapped.
  function wrapSetter(prototype, property) {
    var descriptor = getOwnPropertyDescriptor(prototype, property);
    if (!descriptor || !descriptor.set) {
      return;
    }
    var set = descriptor.set;
    defineProperty(prototype, property, {
      configurable: true,
      enumerable: descriptor.enumerable,
      get: descriptor.get,
      set: function (value) {
        apply(set, this, [value === null ? '' : clean(value)]);
      },
    });
  }

  function wrapMethod(owner, method, first, last) {
    var original = owner[method];
    if (typeof original !== 'function') {
      return;
    }
    owner[method] = function () {
      var args = [];
      for (var index = 0; index < arguments.length; index += 1) {
        defineProperty(args, index, {
          value: index >= first && index <= last ? clean(arguments[index]) : arguments[index],
          writable: true,
          enumerable: true,
          configurable: true,
        });
      }
      return apply(original, this, args);
    };
  }

  Document.prototype.write = refuseWrite;
  Document.prototype.writeln = refuseWrite;
  wrapSetter(Element.prototype, 'innerHTML');
  wrapSetter(Element.prototype, 'outerHTML');
  wrapSetter(ShadowRoot.prototype, 'innerHTML');
  wrapSetter(HTMLIFrameElement.prototype, 'srcdoc');
  wrapMethod(Element.prototype, 'insertAdjacentHTML', 1, 1);
  wrapMethod(Element.prototype, 'setHTMLUnsafe', 0, 0);
  wrapMethod(Element.prototype, 'setHTML', 0, 0);
  wrapMethod(ShadowRoot.prototype, 'setHTMLUnsafe', 0, 0);
  wrapMethod(ShadowRoot.prototype, 'setHTML', 0, 0);
  wrapMethod(Document, 'parseHTMLUnsafe', 0, 0);
  wrapMethod(Document, 'parseHTML', 0, 0);
  wrapMethod(Range.prototype, 'createContextualFragment', 0, 0);
  wrapMethod(Document.prototype, 'execCommand', 2, 2);

  // An entity of an XML document can hold a tag in a form that no cleaning of the text sees.
  var parseFromString = DOMParser.prototype.parseFromString;
  DOMParser.prototype.parseFromString = function (markup, type) {
    var text = '' + markup;
    var kind = '' + type;
    if (kind !== 'text/html' && apply(indexOf, apply(toLowerCase, text, []), ['<!entity']) !== -1) {
      throw new TypeErrorType('a page cannot parse a document with entities');
    }
    return apply(parseFromString, this, [clean(text), kind]);
  };

  var setAttribute = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (name, value) {
    var attribute = '' + name;
    return apply(setAttribute, this, [
      attribute,
      apply(toLowerCase, attribute, []) === 'srcdoc' ? clean(value) : value,
    ]);
  };

  function post(message) {
    message.nixie = true;
    parentWindow.postMessage(message, '*');
  }

  function fail(code) {
    var error = new Error(code);
    error.code = code;
    return error;
  }

  // The address as nixie keeps it, so one written another way still finds its source.
  function normalize(url) {
    try {
      return new URL(String(url)).href;
    } catch (error) {
      return '';
    }
  }

  function reportStatus() {
    if (!reportedKey) return;
    var registered = [];
    if (inputHandlers.length) registered.push('onInputsChanged');
    if (handlers.length) registered.push('onMessage');
    if (dataHandlers.length) registered.push('onData');
    if (reportedHandlers === registered.length) return;
    reportedHandlers = registered.length;
    post({ type: 'status', inputKey: reportedKey, handlers: registered });
  }

  function receive(data) {
    handlers.slice().forEach(function (handler) {
      try {
        handler(data);
      } catch (error) {
        post({ type: 'error', message: String(error && error.stack ? error.stack : error) });
      }
    });
  }

  window.addEventListener('message', function (event) {
    var message = event.data;
    if (event.source !== parentWindow || !message || message.nixie !== true) {
      return;
    }
    if (message.type === 'message') {
      receive(message.data);
    } else if (message.type === 'inspect') {
      reportedHandlers = undefined;
      reportStatus();
    } else if (message.type === 'inputs') {
      var nextKey = JSON.stringify(message.data);
      if (reportedKey !== message.inputKey) {
        reportedKey = message.inputKey;
        reportedHandlers = undefined;
      }
      if (nextKey !== inputKey) {
        inputKey = nextKey;
        inputs = message.data;
        inputHandlers.slice().forEach(function (handler) {
          try {
            handler(inputs);
          } catch (error) {
            post({ type: 'error', message: String(error && error.stack ? error.stack : error) });
          }
        });
      }
      reportStatus();
    } else if (message.type === 'data-result') {
      var request = dataRequests[message.id];
      delete dataRequests[message.id];
      if (request) {
        if (message.ok === true) {
          request.resolve(message.value);
        } else {
          request.reject(fail(String(message.code)));
        }
      }
    } else if (message.type === 'data-changed') {
      dataHandlers.slice().forEach(function (handler) {
        try {
          handler(String(message.url));
        } catch (error) {
          post({ type: 'error', message: String(error && error.stack ? error.stack : error) });
        }
      });
    }
  });

  window.addEventListener('error', function (event) {
    post({ type: 'error', message: String(event.message || 'Uncaught error') });
  });

  window.addEventListener('error', function (event) {
    if (event.target && event.target !== window && event.target.getAttribute) {
      var path = event.target.getAttribute('src');
      if (path) post({ type: 'error', message: 'Could not load ' + path });
    }
  }, true);

  window.addEventListener('unhandledrejection', function (event) {
    post({ type: 'error', message: 'Unhandled rejection: ' + String(event.reason) });
  });

  var logError = console.error;
  console.error = function () {
    post({ type: 'error', message: Array.prototype.map.call(arguments, String).join(' ') });
    return logError.apply(console, arguments);
  };

  // A touch inside the frame never reaches the page around the frame, so the bridge tells it, at most 4 times
  // a second. The listener is the first on the window and sees the event before any the page adds.
  var lastTouchAt = 0;
  function touch() {
    var now = Date.now();
    if (now - lastTouchAt >= 250) {
      lastTouchAt = now;
      post({ type: 'touch' });
    }
  }
  window.addEventListener('pointerdown', touch, true);
  window.addEventListener('pointermove', touch, true);

  window.addEventListener('load', function () {
    post({ type: 'ready' });
  });

  Object.defineProperty(window, 'nixie', {
    value: Object.freeze({
      get inputs() { return inputs; },
      onInputsChanged: function (handler) {
        inputHandlers.push(handler);
        reportStatus();
      },
      send: function (name, data, options) {
        var message = { type: 'event', name: String(name), wake: !!(options && options.wake === true) };
        if (data !== undefined) {
          message.data = JSON.parse(JSON.stringify(data));
        }
        post(message);
      },
      onMessage: function (handler) {
        handlers.push(handler);
        reportStatus();
      },
      data: function (url) {
        var key = normalize(url);
        if (sources.indexOf(key) === -1) {
          return Promise.reject(fail('NOT_DECLARED'));
        }
        return new Promise(function (resolve, reject) {
          dataRequestCount += 1;
          dataRequests[dataRequestCount] = { resolve: resolve, reject: reject };
          post({ type: 'data', id: dataRequestCount, url: key });
        });
      },
      onData: function (handler) {
        dataHandlers.push(handler);
        reportStatus();
      },
      size: function () {
        return { width: window.innerWidth, height: window.innerHeight };
      },
      image: function (image) {
        if (!Object.prototype.hasOwnProperty.call(pictures, image)) {
          throw fail('NOT_DECLARED');
        }
        return new URL(pictures[image], document.baseURI).href;
      },
    }),
  });
})();`;
