/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/vouch_exchange.json`.
 */
export type VouchExchange = {
  "address": "5PHVkeXQ2LofzNsxaKBTFAiRb1jGYaTFq8eSGoQTtinD",
  "metadata": {
    "name": "vouchExchange",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "Vouchbook exchange: settles off-chain matched, user-signed orders"
  },
  "instructions": [
    {
      "name": "cancelOrder",
      "docs": [
        "Permanently cancels one order, whatever the matcher does."
      ],
      "discriminator": [
        95,
        129,
        237,
        240,
        8,
        49,
        223,
        132
      ],
      "accounts": [
        {
          "name": "fill",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  102,
                  105,
                  108,
                  108
                ]
              },
              {
                "kind": "account",
                "path": "owner"
              },
              {
                "kind": "arg",
                "path": "nonce"
              }
            ]
          }
        },
        {
          "name": "owner",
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
          "name": "nonce",
          "type": "u64"
        }
      ]
    },
    {
      "name": "claimCreatorFee",
      "docs": [
        "The creator's half of the pot, for a right call, into the linked wallet's exchange balance."
      ],
      "discriminator": [
        26,
        97,
        138,
        203,
        132,
        171,
        141,
        252
      ],
      "accounts": [
        {
          "name": "market",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  114,
                  107,
                  101,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "market.takeId",
                "account": "market"
              }
            ]
          }
        },
        {
          "name": "trader",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  116,
                  114,
                  97,
                  100,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "creator"
              }
            ]
          }
        },
        {
          "name": "creator",
          "writable": true,
          "signer": true
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "collectPlatformFees",
      "docs": [
        "Moves accrued platform fees into the admin's exchange balance."
      ],
      "discriminator": [
        191,
        153,
        219,
        164,
        5,
        65,
        153,
        48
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
          "name": "trader",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  116,
                  114,
                  97,
                  100,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "admin"
              }
            ]
          }
        },
        {
          "name": "admin",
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
      "args": []
    },
    {
      "name": "createMarket",
      "docs": [
        "Created before the take is registered: the registry records this account as the take's",
        "market. Orders rest until `auction_end_ts`, trade live until `trading_end_ts`."
      ],
      "discriminator": [
        103,
        226,
        97,
        235,
        200,
        188,
        251,
        254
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
          "name": "market",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  114,
                  107,
                  101,
                  116
                ]
              },
              {
                "kind": "arg",
                "path": "takeId"
              }
            ]
          }
        },
        {
          "name": "operator",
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
          "name": "takeId",
          "type": "u64"
        },
        {
          "name": "auctionEndTs",
          "type": "i64"
        },
        {
          "name": "tradingEndTs",
          "type": "i64"
        }
      ]
    },
    {
      "name": "deposit",
      "discriminator": [
        242,
        35,
        198,
        137,
        82,
        225,
        242,
        182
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
          "name": "trader",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  116,
                  114,
                  97,
                  100,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          }
        },
        {
          "name": "source",
          "writable": true
        },
        {
          "name": "vault",
          "writable": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "owner",
          "writable": true,
          "signer": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    },
    {
      "name": "initConfig",
      "docs": [
        "`vault` is a token account for `mint` owned by the config PDA, created beforehand",
        "(for example as the config PDA's associated token account)."
      ],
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
          "name": "mint"
        },
        {
          "name": "vault"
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
          "name": "operator",
          "type": "pubkey"
        },
        {
          "name": "takerFeeBps",
          "type": "u16"
        }
      ]
    },
    {
      "name": "openLive",
      "docs": [
        "After the opening auction has been settled (or found to meet the minimum), the market",
        "trades continuously."
      ],
      "discriminator": [
        99,
        238,
        25,
        30,
        146,
        54,
        99,
        7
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
          "name": "market",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  114,
                  107,
                  101,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "market.takeId",
                "account": "market"
              }
            ]
          }
        },
        {
          "name": "operator",
          "signer": true,
          "relations": [
            "config"
          ]
        }
      ],
      "args": []
    },
    {
      "name": "redeem",
      "docs": [
        "Winning shares pay 1 mUSDC each (a void market pays 0.5 per share), plus this position's",
        "share of the pot for pre-market winners. Paid into the trader's exchange balance."
      ],
      "discriminator": [
        184,
        12,
        86,
        149,
        70,
        196,
        97,
        225
      ],
      "accounts": [
        {
          "name": "market",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  114,
                  107,
                  101,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "market.takeId",
                "account": "market"
              }
            ]
          }
        },
        {
          "name": "position",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  115,
                  105,
                  116,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "market"
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          }
        },
        {
          "name": "trader",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  116,
                  114,
                  97,
                  100,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          }
        },
        {
          "name": "owner",
          "writable": true,
          "signer": true
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "resolveMarket",
      "docs": [
        "Reads the registry's verdict. Anyone can call it once the take is settled there."
      ],
      "discriminator": [
        155,
        23,
        80,
        173,
        46,
        74,
        23,
        239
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
          "name": "market",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  114,
                  107,
                  101,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "market.takeId",
                "account": "market"
              }
            ]
          }
        },
        {
          "name": "take",
          "docs": [
            "The registry's record of this market's take."
          ]
        }
      ],
      "args": []
    },
    {
      "name": "settleMatch",
      "docs": [
        "Settle `fill` shares between two signed orders. `price_bps` is the price of the taker's",
        "outcome. Each order's signature is checked once, on its first fill: the transaction must",
        "carry an Ed25519 program instruction that verified the owner's signature over the order's",
        "text. Later fills match the order by the hash stored in its fill account."
      ],
      "discriminator": [
        71,
        124,
        117,
        96,
        191,
        217,
        116,
        24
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
          "name": "market",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  114,
                  107,
                  101,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "market.takeId",
                "account": "market"
              }
            ]
          }
        },
        {
          "name": "operator",
          "writable": true,
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "takerTrader",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  116,
                  114,
                  97,
                  100,
                  101,
                  114
                ]
              },
              {
                "kind": "arg",
                "path": "taker.owner"
              }
            ]
          }
        },
        {
          "name": "makerTrader",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  116,
                  114,
                  97,
                  100,
                  101,
                  114
                ]
              },
              {
                "kind": "arg",
                "path": "maker.owner"
              }
            ]
          }
        },
        {
          "name": "takerPosition",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  115,
                  105,
                  116,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "market"
              },
              {
                "kind": "arg",
                "path": "taker.owner"
              }
            ]
          }
        },
        {
          "name": "makerPosition",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  115,
                  105,
                  116,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "market"
              },
              {
                "kind": "arg",
                "path": "maker.owner"
              }
            ]
          }
        },
        {
          "name": "takerFill",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  102,
                  105,
                  108,
                  108
                ]
              },
              {
                "kind": "arg",
                "path": "taker.owner"
              },
              {
                "kind": "arg",
                "path": "taker.nonce"
              }
            ]
          }
        },
        {
          "name": "makerFill",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  102,
                  105,
                  108,
                  108
                ]
              },
              {
                "kind": "arg",
                "path": "maker.owner"
              },
              {
                "kind": "arg",
                "path": "maker.nonce"
              }
            ]
          }
        },
        {
          "name": "instructions",
          "address": "Sysvar1nstructions1111111111111111111111111"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "taker",
          "type": {
            "defined": {
              "name": "order"
            }
          }
        },
        {
          "name": "maker",
          "type": {
            "defined": {
              "name": "order"
            }
          }
        },
        {
          "name": "fill",
          "type": "u64"
        },
        {
          "name": "priceBps",
          "type": "u16"
        }
      ]
    },
    {
      "name": "updateConfig",
      "discriminator": [
        29,
        158,
        252,
        191,
        10,
        83,
        219,
        99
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
          "name": "operator",
          "type": "pubkey"
        },
        {
          "name": "takerFeeBps",
          "type": "u16"
        }
      ]
    },
    {
      "name": "withdraw",
      "discriminator": [
        183,
        18,
        70,
        156,
        148,
        109,
        161,
        34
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
          "name": "trader",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  116,
                  114,
                  97,
                  100,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          }
        },
        {
          "name": "destination",
          "writable": true
        },
        {
          "name": "vault",
          "writable": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "owner",
          "signer": true,
          "relations": [
            "trader"
          ]
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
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
      "name": "market",
      "discriminator": [
        219,
        190,
        213,
        55,
        0,
        227,
        198,
        154
      ]
    },
    {
      "name": "orderFill",
      "discriminator": [
        223,
        106,
        132,
        99,
        54,
        165,
        224,
        191
      ]
    },
    {
      "name": "position",
      "discriminator": [
        170,
        188,
        143,
        228,
        122,
        64,
        247,
        208
      ]
    },
    {
      "name": "trader",
      "discriminator": [
        74,
        133,
        32,
        105,
        47,
        50,
        5,
        238
      ]
    }
  ],
  "events": [
    {
      "name": "creatorFeeClaimed",
      "discriminator": [
        54,
        120,
        193,
        26,
        161,
        47,
        187,
        207
      ]
    },
    {
      "name": "deposited",
      "discriminator": [
        111,
        141,
        26,
        45,
        161,
        35,
        100,
        57
      ]
    },
    {
      "name": "marketCreated",
      "discriminator": [
        88,
        184,
        130,
        231,
        226,
        84,
        6,
        58
      ]
    },
    {
      "name": "marketOpened",
      "discriminator": [
        98,
        146,
        98,
        81,
        117,
        211,
        121,
        211
      ]
    },
    {
      "name": "marketResolved",
      "discriminator": [
        89,
        67,
        230,
        95,
        143,
        106,
        199,
        202
      ]
    },
    {
      "name": "orderCancelled",
      "discriminator": [
        108,
        56,
        128,
        68,
        168,
        113,
        168,
        239
      ]
    },
    {
      "name": "orderMatched",
      "discriminator": [
        211,
        0,
        178,
        174,
        61,
        245,
        45,
        250
      ]
    },
    {
      "name": "redeemed",
      "discriminator": [
        14,
        29,
        183,
        71,
        31,
        165,
        107,
        38
      ]
    },
    {
      "name": "withdrawn",
      "discriminator": [
        20,
        89,
        223,
        198,
        194,
        124,
        219,
        13
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "feeTooHigh",
      "msg": "Fee is above the maximum"
    },
    {
      "code": 6001,
      "name": "wrongVault",
      "msg": "The vault is not a token account for the mint owned by the exchange"
    },
    {
      "code": 6002,
      "name": "zeroAmount",
      "msg": "Amount must be above zero"
    },
    {
      "code": 6003,
      "name": "overflow",
      "msg": "Arithmetic overflow"
    },
    {
      "code": 6004,
      "name": "insufficientBalance",
      "msg": "Not enough mUSDC in the exchange balance"
    },
    {
      "code": 6005,
      "name": "insufficientShares",
      "msg": "Not enough shares"
    },
    {
      "code": 6006,
      "name": "invalidTimes",
      "msg": "Trading end must be after the auction end"
    },
    {
      "code": 6007,
      "name": "wrongPhase",
      "msg": "The market is not in a phase that allows this"
    },
    {
      "code": 6008,
      "name": "tradingClosed",
      "msg": "Trading has ended"
    },
    {
      "code": 6009,
      "name": "badPrice",
      "msg": "Price must be between 0.0001 and 0.9999"
    },
    {
      "code": 6010,
      "name": "selfTrade",
      "msg": "An order cannot match its own owner"
    },
    {
      "code": 6011,
      "name": "ordersDoNotCross",
      "msg": "These orders cannot be matched with each other"
    },
    {
      "code": 6012,
      "name": "auctionMintOnly",
      "msg": "The opening auction only creates new pairs"
    },
    {
      "code": 6013,
      "name": "priceOutsideLimit",
      "msg": "The price is outside an order's limit"
    },
    {
      "code": 6014,
      "name": "orderExpired",
      "msg": "The order has expired"
    },
    {
      "code": 6015,
      "name": "missingSignature",
      "msg": "No verified signature for this order in the transaction"
    },
    {
      "code": 6016,
      "name": "orderCancelled",
      "msg": "The order was cancelled"
    },
    {
      "code": 6017,
      "name": "nonceReused",
      "msg": "This nonce belongs to a different order"
    },
    {
      "code": 6018,
      "name": "overfill",
      "msg": "The fill is larger than what is left of the order"
    },
    {
      "code": 6019,
      "name": "wrongTake",
      "msg": "The take does not belong to this market"
    },
    {
      "code": 6020,
      "name": "notSettledYet",
      "msg": "The take has no outcome yet"
    },
    {
      "code": 6021,
      "name": "notTheCreator",
      "msg": "Signer is not the creator of this right call"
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
            "name": "operator",
            "docs": [
              "Creates markets and settles matches (the matcher and keeper)."
            ],
            "type": "pubkey"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "vault",
            "type": "pubkey"
          },
          {
            "name": "takerFeeBps",
            "docs": [
              "Charged to the taker on live trades; half to the platform, half to the market's pot."
            ],
            "type": "u16"
          },
          {
            "name": "platformFees",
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
      "name": "creatorFeeClaimed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "creator",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "deposited",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "balance",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "market",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "takeId",
            "type": "u64"
          },
          {
            "name": "phase",
            "type": {
              "defined": {
                "name": "phase"
              }
            }
          },
          {
            "name": "outcome",
            "type": {
              "option": {
                "defined": {
                  "name": "vouchExchangeOutcome"
                }
              }
            }
          },
          {
            "name": "auctionEndTs",
            "type": "i64"
          },
          {
            "name": "tradingEndTs",
            "type": "i64"
          },
          {
            "name": "pairs",
            "docs": [
              "Outstanding Yes/No pairs, each backed by 1 mUSDC."
            ],
            "type": "u64"
          },
          {
            "name": "volume",
            "docs": [
              "mUSDC traded (taker side for live trades, pairs for the auction)."
            ],
            "type": "u64"
          },
          {
            "name": "feePot",
            "docs": [
              "Fees owed to the creator and pre-market winners, split at resolution."
            ],
            "type": "u64"
          },
          {
            "name": "auctionYes",
            "docs": [
              "Shares bought in the opening auction, per outcome: the pot is shared pro rata to these."
            ],
            "type": "u64"
          },
          {
            "name": "auctionNo",
            "type": "u64"
          },
          {
            "name": "creator",
            "type": {
              "option": "pubkey"
            }
          },
          {
            "name": "creatorCut",
            "type": "u64"
          },
          {
            "name": "winnersCut",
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
      "name": "marketCreated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "takeId",
            "type": "u64"
          },
          {
            "name": "auctionEndTs",
            "type": "i64"
          },
          {
            "name": "tradingEndTs",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "marketOpened",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "pairs",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "marketResolved",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "void",
            "type": "bool"
          },
          {
            "name": "outcome",
            "type": {
              "option": {
                "defined": {
                  "name": "vouchExchangeOutcome"
                }
              }
            }
          },
          {
            "name": "creatorCut",
            "type": "u64"
          },
          {
            "name": "winnersCut",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "matchKind",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "normal"
          },
          {
            "name": "mint"
          },
          {
            "name": "merge"
          }
        ]
      }
    },
    {
      "name": "order",
      "docs": [
        "A signed order. The market is the account it is settled against; it is part of the signed",
        "text, so an order cannot be replayed on another market."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "side",
            "type": {
              "defined": {
                "name": "orderSide"
              }
            }
          },
          {
            "name": "outcome",
            "type": {
              "defined": {
                "name": "vouchExchangeOutcome"
              }
            }
          },
          {
            "name": "priceBps",
            "docs": [
              "Limit: the most a buy pays, the least a sell accepts, per share."
            ],
            "type": "u16"
          },
          {
            "name": "size",
            "docs": [
              "Shares, 6 decimals (1_000_000 is one share, which pays 1 mUSDC if it wins)."
            ],
            "type": "u64"
          },
          {
            "name": "nonce",
            "docs": [
              "Unique per owner; identifies the order's fill account."
            ],
            "type": "u64"
          },
          {
            "name": "expiry",
            "docs": [
              "Unix seconds after which it no longer fills."
            ],
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "orderCancelled",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "nonce",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "orderFill",
      "docs": [
        "How much of one order has filled. Created on its first fill (or an on-chain cancel)."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "nonce",
            "type": "u64"
          },
          {
            "name": "orderHash",
            "docs": [
              "sha256 of the signed order text; later fills must be the same order."
            ],
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "filled",
            "type": "u64"
          },
          {
            "name": "cancelled",
            "type": "bool"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "orderMatched",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "kind",
            "type": {
              "defined": {
                "name": "matchKind"
              }
            }
          },
          {
            "name": "auction",
            "type": "bool"
          },
          {
            "name": "taker",
            "type": "pubkey"
          },
          {
            "name": "takerNonce",
            "type": "u64"
          },
          {
            "name": "takerSide",
            "type": {
              "defined": {
                "name": "orderSide"
              }
            }
          },
          {
            "name": "takerOutcome",
            "type": {
              "defined": {
                "name": "vouchExchangeOutcome"
              }
            }
          },
          {
            "name": "maker",
            "type": "pubkey"
          },
          {
            "name": "makerNonce",
            "type": "u64"
          },
          {
            "name": "makerSide",
            "type": {
              "defined": {
                "name": "orderSide"
              }
            }
          },
          {
            "name": "makerOutcome",
            "type": {
              "defined": {
                "name": "vouchExchangeOutcome"
              }
            }
          },
          {
            "name": "fill",
            "type": "u64"
          },
          {
            "name": "priceBps",
            "docs": [
              "Price of the taker's outcome."
            ],
            "type": "u16"
          },
          {
            "name": "takerNotional",
            "type": "u64"
          },
          {
            "name": "fee",
            "type": "u64"
          },
          {
            "name": "takerBalance",
            "type": "u64"
          },
          {
            "name": "makerBalance",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "orderSide",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "buy"
          },
          {
            "name": "sell"
          }
        ]
      }
    },
    {
      "name": "phase",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "auction"
          },
          {
            "name": "live"
          },
          {
            "name": "resolved"
          },
          {
            "name": "void"
          }
        ]
      }
    },
    {
      "name": "position",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "yes",
            "type": "u64"
          },
          {
            "name": "no",
            "type": "u64"
          },
          {
            "name": "auctionYes",
            "type": "u64"
          },
          {
            "name": "auctionNo",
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
          }
        ]
      }
    },
    {
      "name": "redeemed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "payout",
            "type": "u64"
          },
          {
            "name": "bonus",
            "type": "u64"
          },
          {
            "name": "balance",
            "type": "u64"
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
                "name": "takeRegistryOutcome"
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
    },
    {
      "name": "trader",
      "docs": [
        "A trader's free mUSDC inside the exchange."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "balance",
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
      "name": "withdrawn",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "balance",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "takeRegistryOutcome",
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
      "name": "vouchExchangeOutcome",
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
    }
  ]
};
