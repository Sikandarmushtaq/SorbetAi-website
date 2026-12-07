import { useState } from 'react';

import {
  API_ORIGIN,
} from '../../../services/apiConfig';

import './CommerceMessageBlocks.css';

/* ==========================================
   BACKEND AVAILABILITY ENUMS
   ========================================== */

const availabilityLabels = {
  in_stock: 'In stock',
  low_stock: 'Only a few left',
  out_of_stock: 'Out of stock',
  available: 'Available',
};

const present = value =>
  value !== null &&
  value !== undefined &&
  value !== '';

/* ==========================================
   PRICE FORMATTING

   Never assume a currency or missing price.
   ========================================== */

function money(value, currency) {
  if (
    !present(value) ||
    !present(currency) ||
    !Number.isFinite(Number(value))
  ) {
    return null;
  }

  return `${currency} ${
    Number(value).toLocaleString(
      undefined,
      {
        maximumFractionDigits: 2,
      }
    )
  }`;
}

/* ==========================================
   SAFE BACKEND URL HANDLING
   ========================================== */

function safeUrl(
  value,
  relative = false
) {
  if (
    typeof value !== 'string' ||
    !value.trim()
  ) {
    return '';
  }

  try {
    const url = relative

      ? new URL(
          value,
          API_ORIGIN
        )

      : new URL(value);

    return (
      ['http:', 'https:']
        .includes(url.protocol) &&

      !url.username &&
      !url.password
    )
      ? url.href
      : '';

  } catch {
    return '';
  }
}

/* ==========================================
   PRODUCT IMAGE
   ========================================== */

function ProductImage({
  src,
  name,
}) {
  const [failed, setFailed] =
    useState(false);

  return src && !failed ? (
    <img
      className="bb-commerce-image"

      src={src}

      alt={name || 'Product'}

      loading="lazy"

      referrerPolicy="no-referrer"

      onError={() =>
        setFailed(true)
      }
    />
  ) : (
    <div className="bb-commerce-placeholder">
      Image unavailable
    </div>
  );
}

/* ==========================================
   INDIVIDUAL PRODUCT CARD
   ========================================== */

function ProductCard({ product }) {
  if (
    !product ||
    typeof product !== 'object'
  ) {
    return null;
  }

  const image =
    safeUrl(
      product.image_url,
      true
    );

  const link =
    safeUrl(product.product_link);

  /* Never reveal non-public prices */

  const price =
    product.price_visibility === 'Public'

      ? money(
          product.price,
          product.currency
        )

      : null;

  /* Exact stock must be returned by API */

  const stock =
    typeof product.stock === 'number' &&

    Number.isFinite(product.stock) &&

    product.stock >= 0

      ? product.stock

      : null;

  return (
    <article className="bb-commerce-card">

      <ProductImage
        key={image}

        src={image}

        name={product.name}
      />

      <div className="bb-commerce-content">

        <strong>
          {product.name || 'Product'}
        </strong>

        {product.description && (
          <p>
            {product.description}
          </p>
        )}

        {price && (
          <strong className="bb-commerce-price">
            {price}
          </strong>
        )}

        {product.price_visibility ===
          'Ask first' && (
            <small>
              Ask for price
            </small>
          )}

        {availabilityLabels[
          product.availability
        ] && (
          <span
            className="bb-commerce-stock"

            data-availability={
              product.availability
            }
          >
            {
              availabilityLabels[
                product.availability
              ]
            }
          </span>
        )}

        {stock !== null && (
          <small>
            Stock: {stock}
          </small>
        )}

        {product.category && (
          <small>
            Category: {product.category}
          </small>
        )}

        {product.sku && (
          <small>
            SKU: {product.sku}
          </small>
        )}

        {link && (
          <a
            className="bb-commerce-link"

            href={link}

            target="_blank"

            rel="noopener noreferrer"
          >
            View product
          </a>
        )}

      </div>

    </article>
  );
}

/* ==========================================
   ORDER SUMMARY AND CONFIRMATION

   Test and live orders are separated.
   ========================================== */

function OrderBlock({
  block,
  mode,
  allowOrderActions,
  onOrderAction,
}) {
  const test =
    mode === 'test';

  const summary =
    block.type === 'order_summary';

  if (
    (
      test &&
      block.test !== true
    ) ||

    (
      !test &&
      block.test !== false
    ) ||

    (
      !test &&
      !summary &&
      !block.order_number
    )
  ) {
    return (
      <div
        className="bb-commerce-card bb-commerce-content"
        role="alert"
      >
        Order preview status could
        not be verified.
      </div>
    );
  }

  const total =
    money(
      block.total,
      block.currency
    );

  return (
    <article className="bb-commerce-card bb-commerce-content">

      {test && (
        <span className="bb-commerce-test-label">
          Test — no real order
        </span>
      )}

      <strong>
        {summary

          ? 'Order summary'

          : test

            ? 'Order confirmation preview'

            : 'Order receipt'}
      </strong>

      {/* ORDER ITEMS */}

      {summary &&
        Array.isArray(block.items) &&

        block.items.map(
          (item, index) => (
            <div
              className="bb-commerce-line"

              key={index}
            >
              <div>

                <strong>
                  {item.product_name ||
                    'Item'}
                </strong>

                {present(item.quantity) && (
                  <small>
                    Quantity: {item.quantity}
                  </small>
                )}

                {money(
                  item.unit_price,
                  block.currency
                ) && (
                  <small>
                    Unit price:
                    {' '}

                    {money(
                      item.unit_price,
                      block.currency
                    )}
                  </small>
                )}

              </div>

              {money(
                item.line_total,
                block.currency
              ) && (
                <strong>
                  {money(
                    item.line_total,
                    block.currency
                  )}
                </strong>
              )}

            </div>
          )
        )}

      {/* BACKEND TOTAL */}

      {total && (
        <div className="bb-commerce-line">

          <strong>Total</strong>

          <strong>{total}</strong>

        </div>
      )}

      {/* CUSTOMER DETAILS */}

      {summary &&

        [
          [
            'Customer',
            block.customer_name,
          ],

          [
            'Phone',
            block.phone,
          ],

          [
            'Delivery address',
            block.delivery_address,
          ],
        ]

          .filter(
            ([, value]) =>
              present(value)
          )

          .map(
            ([label, value]) => (
              <small key={label}>
                {label}: {value}
              </small>
            )
          )}

      {/* CONFIRMATION RESPONSE */}

      {!summary && (
        <>

          {!test &&
            block.order_number && (
              <strong>
                Order: {block.order_number}
              </strong>
            )}

          {block.status && (
            <small>
              Status:
              {' '}

              {String(block.status)
                .replaceAll('_', ' ')}
            </small>
          )}

        </>
      )}

      {/* SANDBOX INSTRUCTIONS */}

      {test && summary && (
        <small>
          Type YES in the test
          conversation to simulate
          confirmation.
        </small>
      )}

      {/* LIVE WIDGET ACTIONS

          These buttons are not available
          in Test AI. The public widget
          will connect them later.
      */}

      {!test &&
        summary &&
        allowOrderActions &&
        typeof onOrderAction ===
          'function' && (
            <div className="bb-commerce-actions">

              <button
                type="button"

                className="bb-commerce-link"

                onClick={() =>
                  onOrderAction('Confirm')
                }
              >
                Confirm
              </button>

              <button
                type="button"

                className="bb-commerce-link"

                onClick={() =>
                  onOrderAction('Edit')
                }
              >
                Edit
              </button>

            </div>
          )}

    </article>
  );
}

/* ==========================================
   STRUCTURED MESSAGE BLOCK RENDERER
   ========================================== */

export default function CommerceMessageBlocks({
  blocks,
  mode = 'test',
  allowOrderActions = false,
  onOrderAction,
}) {
  if (!Array.isArray(blocks)) {
    return null;
  }

  return (
    <div className="bb-commerce-blocks">

      {blocks.map(
        (block, index) => {

          /* SINGLE PRODUCT */

          if (
            block?.type ===
            'product_card'
          ) {
            return (
              <ProductCard

                key={index}

                product={block.product}
              />
            );
          }

          /* PRODUCT CAROUSEL */

          if (
            block?.type ===
              'product_carousel' &&

            Array.isArray(
              block.products
            )
          ) {
            return (
              <div
                key={index}

                className="bb-commerce-carousel"

                aria-label="Products"

                tabIndex={0}
              >

                {block.products.map(
                  (product, itemIndex) => (
                    <ProductCard
                      key={`${
                        product?.id ||
                        'product'
                      }-${itemIndex}`}

                      product={product}
                    />
                  )
                )}

              </div>
            );
          }

          /* ORDER BLOCKS */

          if (
            [
              'order_summary',
              'order_confirmation',
            ].includes(block?.type)
          ) {
            return (
              <OrderBlock

                key={index}

                block={block}

                mode={mode}

                allowOrderActions={
                  allowOrderActions
                }

                onOrderAction={
                  onOrderAction
                }
              />
            );
          }

          /* Unknown future block:
             preserve assistant text. */

          return null;
        }
      )}

    </div>
  );
}