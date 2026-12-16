/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/take_registry.json`.
 */
export type TakeRegistry = {
  "address": "6DEH1jQgr5ZN2Wm11E4r99JFEVQsVQPkst5mmHSTbsgb",
  "metadata": {
    "name": "takeRegistry",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "Created with Anchor"
  },
  "instructions": [
    {
      "name": "closeWithoutOutcome",
      "docs": [
        "Terminal states that do not come from a price: nobody took the other side (Refunded),",
        "no valid observation (Void), or pulled before the challenge closed (Cancelled)."
      ],
      "discriminator": [
        125,
        135,
        224,
        57,
        237,
        226,
        171,
        12
      ],
      "accounts": [
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "take",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  116,
                  97,
                  107,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "take.id",
                "account": "take"
              }
            ]
          }
        },
        {
          "name": "curator",
          "signer": true,
          "relations": [
            "config"
          ]
        }
      ],
      "args": [
        {
          "name": "status",
          "type": {
            "defined": {
              "name": "takeStatus"
            }
          }
        }
      ]
    },
    {
      "name": "confirmTake",
      "docs": [
        "The creator's wallet signs to say \"this is my call\". Only the wallet the curator linked",
        "to the handle at registration can confirm."
      ],
      "discriminator": [
        4,
        131,
        91,
        178,
        196,
        184,
        247,
        78
      ],
      "accounts": [
        {
          "name": "take",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  116,
                  97,
                  107,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "take.id",
                "account": "take"
              }
            ]
          }
        },
        {
          "name": "creator",
          "signer": true
        }
      ],
      "args": []
    },
    {
      "name": "initConfig",
      "discriminator": [
        23,
        235,
        115,
        232,
        168,
        96,
        1,
        231
      ],
      "accounts": [
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "admin",
          "writable": true,
          "signer": true
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "curator",
          "type": "pubkey"
        },
        {
          "name": "resolver",
          "type": "pubkey"
        }
      ]
    },
    {
      "name": "recordResolution",
      "discriminator": [
        106,
        22,
        55,
        161,
        18,
        187,
        28,
        2
      ],
      "accounts": [
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "take",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  116,
                  97,
                  107,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "take.id",
                "account": "take"
              }
            ]
          }
        },
        {
          "name": "resolver",
          "signer": true,
          "relations": [
            "config"
          ]
        }
      ],
      "args": [
        {
          "name": "args",
          "type": {
            "defined": {
              "name": "resolutionArgs"
            }
          }
        }
      ]
    },
    {
      "name": "registerTake",
      "discriminator": [
        138,
        254,
        3,
        231,
        239,
        86,
        206,
        52
      ],
      "accounts": [
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "take",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  116,
                  97,
                  107,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "config.takeCount",
                "account": "config"
              }
            ]
          }
        },
        {
          "name": "betVault",
          "docs": [
            "curator created it."
          ]
        },
        {
          "name": "curator",
          "writable": true,
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "args",
          "type": {
            "defined": {
              "name": "takeArgs"
            }
          }
        }
      ]
    },
    {
      "name": "setRoles",
      "discriminator": [
        119,
        86,
        129,
        161,
        55,
        23,
        250,
        12
      ],
      "accounts": [
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "config"
          ]
        }
      ],
      "args": [
        {
          "name": "curator",
          "type": "pubkey"
        },
        {
          "name": "resolver",
          "type": "pubkey"
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "config",
      "discriminator": [
        155,
        12,
        170,
        224,
        30,
        250,
        204,
        130
      ]
    },
    {
      "name": "take",
      "discriminator": [
        20,
        19,
        31,
        208,
        66,
        122,
        119,
        187
      ]
    }
  ],
  "events": [
    {
      "name": "takeRegistered",
      "discriminator": [
        210,
        214,
        212,
        124,
        43,
        81,
        21,
        175
      ]
    },
    {
      "name": "takeResolved",
      "discriminator": [
        34,
        222,
        93,
        90,
        24,
        188,
        231,
        239
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "fieldTooLong",
      "msg": "A text field is longer than allowed"
    },
    {
      "code": 6001,
      "name": "invalidTerms",
      "msg": "Terms are invalid (threshold, window or timestamps)"
    },
    {
      "code": 6002,
      "name": "notABetVault",
      "msg": "The linked account is not a pm-AMM bet vault or a Vouchbook exchange market"
    },
    {
      "code": 6003,
      "name": "alreadyConfirmed",
      "msg": "Take is already confirmed by its creator"
    },
    {
      "code": 6004,
      "name": "notTheCreator",
      "msg": "Signer is not the creator wallet linked to this take"
    },
    {
      "code": 6005,
      "name": "wrongStatus",
      "msg": "Take is not in a status that allows this"
    },
    {
      "code": 6006,
      "name": "deadlineNotReached",
      "msg": "The deadline has not been reached"
    },
    {
      "code": 6007,
      "name": "priceOverflow",
      "msg": "Price comparison overflowed"
    }
  ],
  "types": [
    {
      "name": "comparator",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "above"
          },
          {
            "name": "below"
          },
          {
            "name": "between",
            "fields": [
              {
                "name": "upper",
                "type": {
                  "defined": {
                    "name": "price"
                  }
                }
              }
            ]
          }
        ]
      }
    },
    {
      "name": "config",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "curator",
            "type": "pubkey"
          },
          {
            "name": "resolver",
            "type": "pubkey"
          },
          {
            "name": "takeCount",
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "outcome",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "yes"
          },
          {
            "name": "no"
          }
        ]
      }
    },
    {
      "name": "price",
      "docs": [
        "A price as mantissa * 10^expo. Long-tail tokens trade far below $0.01, so a fixed",
        "number of decimals is not enough."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "mantissa",
            "type": "u64"
          },
          {
            "name": "expo",
            "type": "i8"
          }
        ]
      }
    },
    {
      "name": "priceSource",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "coinGeckoOnchainOhlcv"
          },
          {
            "name": "coinGeckoFearGreed"
          },
          {
            "name": "coinGeckoRelative"
          },
          {
            "name": "coinGeckoOnchainHigh"
          },
          {
            "name": "coinGeckoOnchainLow"
          },
          {
            "name": "coinGeckoOnchainFirstHigh",
            "fields": [
              {
                "name": "stop",
                "type": {
                  "defined": {
                    "name": "price"
                  }
                }
              }
            ]
          },
          {
            "name": "coinGeckoOnchainFirstLow",
            "fields": [
              {
                "name": "stop",
                "type": {
                  "defined": {
                    "name": "price"
                  }
                }
              }
            ]
          }
        ]
      }
    },
    {
      "name": "resolution",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "observed",
            "type": {
              "defined": {
                "name": "price"
              }
            }
          },
          {
            "name": "observedAt",
            "type": "i64"
          },
          {
            "name": "outcome",
            "type": {
              "defined": {
                "name": "outcome"
              }
            }
          },
          {
            "name": "evidenceHash",
            "docs": [
              "sha256 of the raw API response used as evidence."
            ],
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "evidenceUri",
            "type": "string"
          },
          {
            "name": "resolvedAt",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "resolutionArgs",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "observed",
            "type": {
              "defined": {
                "name": "price"
              }
            }
          },
          {
            "name": "observedAt",
            "type": "i64"
          },
          {
            "name": "evidenceHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "evidenceUri",
            "type": "string"
          }
        ]
      }
    },
    {
      "name": "side",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "yes"
          },
          {
            "name": "no"
          }
        ]
      }
    },
    {
      "name": "take",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "id",
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "status",
            "type": {
              "defined": {
                "name": "takeStatus"
              }
            }
          },
          {
            "name": "mode",
            "type": {
              "defined": {
                "name": "takeMode"
              }
            }
          },
          {
            "name": "creatorHandle",
            "type": "string"
          },
          {
            "name": "postUrl",
            "type": "string"
          },
          {
            "name": "creatorWallet",
            "type": {
              "option": "pubkey"
            }
          },
          {
            "name": "creatorSide",
            "docs": [
              "The side the creator's call is on. \"SOL above $70\" with creator_side = Yes."
            ],
            "type": {
              "defined": {
                "name": "side"
              }
            }
          },
          {
            "name": "assetSymbol",
            "type": "string"
          },
          {
            "name": "network",
            "type": "string"
          },
          {
            "name": "pool",
            "docs": [
              "DEX pool whose candles settle the take (CoinGecko on-chain pool address)."
            ],
            "type": "string"
          },
          {
            "name": "comparator",
            "type": {
              "defined": {
                "name": "comparator"
              }
            }
          },
          {
            "name": "threshold",
            "type": {
              "defined": {
                "name": "price"
              }
            }
          },
          {
            "name": "observationWindowSecs",
            "docs": [
              "Settlement price is the mean of 1-minute closes over this window, ending at the deadline."
            ],
            "type": "u32"
          },
          {
            "name": "priceSource",
            "type": {
              "defined": {
                "name": "priceSource"
              }
            }
          },
          {
            "name": "commitEndTs",
            "type": "i64"
          },
          {
            "name": "deadlineTs",
            "type": "i64"
          },
          {
            "name": "betVault",
            "type": "pubkey"
          },
          {
            "name": "termsHash",
            "docs": [
              "sha256 of the canonical terms JSON, so the off-chain terms page can be checked."
            ],
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "createdAt",
            "type": "i64"
          },
          {
            "name": "resolution",
            "type": {
              "option": {
                "defined": {
                  "name": "resolution"
                }
              }
            }
          },
          {
            "name": "quote",
            "docs": [
              "The creator's words as posted, kept on-chain so deleting or editing the post changes",
              "nothing. Last field so takes created before it existed still decode (as \"\")."
            ],
            "type": "string"
          }
        ]
      }
    },
    {
      "name": "takeArgs",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "creatorHandle",
            "type": "string"
          },
          {
            "name": "postUrl",
            "type": "string"
          },
          {
            "name": "creatorWallet",
            "type": {
              "option": "pubkey"
            }
          },
          {
            "name": "creatorSide",
            "type": {
              "defined": {
                "name": "side"
              }
            }
          },
          {
            "name": "assetSymbol",
            "type": "string"
          },
          {
            "name": "network",
            "type": "string"
          },
          {
            "name": "pool",
            "type": "string"
          },
          {
            "name": "comparator",
            "type": {
              "defined": {
                "name": "comparator"
              }
            }
          },
          {
            "name": "threshold",
            "type": {
              "defined": {
                "name": "price"
              }
            }
          },
          {
            "name": "observationWindowSecs",
            "type": "u32"
          },
          {
            "name": "priceSource",
            "type": {
              "defined": {
                "name": "priceSource"
              }
            }
          },
          {
            "name": "commitEndTs",
            "type": "i64"
          },
          {
            "name": "deadlineTs",
            "type": "i64"
          },
          {
            "name": "termsHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "quote",
            "type": "string"
          }
        ]
      }
    },
    {
      "name": "takeMode",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "quoted"
          },
          {
            "name": "confirmed"
          }
        ]
      }
    },
    {
      "name": "takeRegistered",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "id",
            "type": "u64"
          },
          {
            "name": "betVault",
            "type": "pubkey"
          },
          {
            "name": "termsHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          }
        ]
      }
    },
    {
      "name": "takeResolved",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "id",
            "type": "u64"
          },
          {
            "name": "outcome",
            "type": {
              "defined": {
                "name": "outcome"
              }
            }
          },
          {
            "name": "observed",
            "type": {
              "defined": {
                "name": "price"
              }
            }
          }
        ]
      }
    },
    {
      "name": "takeStatus",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "open"
          },
          {
            "name": "resolved"
          },
          {
            "name": "refunded"
          },
          {
            "name": "void"
          },
          {
            "name": "cancelled"
          }
        ]
      }
    }
  ]
};
