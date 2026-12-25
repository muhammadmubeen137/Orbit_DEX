// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface IOrbitLimitOrderDEX {
    function quote(address tokenIn, address tokenOut, uint256 amountIn)
        external
        view
        returns (uint256 amountOut, uint256 priceImpactBps);

    function swapExactInput(
        address tokenIn,
        address tokenOut,
        uint256 amountIn,
        uint256 minAmountOut,
        uint256 deadline
    ) external payable returns (uint256 amountOut);
}

contract OrbitLimitOrderBook is ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 public constant MAX_ORDER_DURATION = 30 days;
    uint256 public constant MAX_ORDER_PAGE_SIZE = 50;

    enum Status {
        None,
        Open,
        Filled,
        Cancelled
    }

    struct Order {
        address owner;
        address tokenIn;
        address tokenOut;
        uint256 amountIn;
        uint256 minAmountOut;
        uint64 expiresAt;
        Status status;
    }

    IOrbitLimitOrderDEX public immutable dex;
    uint256 public nextOrderId = 1;
    mapping(uint256 => Order) public orders;
    uint256[] private allOrderIds;

    event OrderCreated(
        uint256 indexed orderId,
        address indexed owner,
        address tokenIn,
        address tokenOut,
        uint256 amountIn,
        uint256 minAmountOut,
        uint64 expiresAt
    );
    event OrderExecuted(uint256 indexed orderId, address indexed executor, uint256 amountOut);
    event OrderCancelled(uint256 indexed orderId, address indexed owner);

    constructor(address dexAddress) {
        require(dexAddress != address(0), "OrbitOrderBook: invalid DEX");
        dex = IOrbitLimitOrderDEX(dexAddress);
    }

    receive() external payable {
        require(msg.sender == address(dex), "OrbitOrderBook: direct ETH disabled");
    }

    function getLatestOrders(uint256 limit)
        external
        view
        returns (uint256[] memory ids, Order[] memory orderPage)
    {
        require(limit > 0 && limit <= MAX_ORDER_PAGE_SIZE, "OrbitOrderBook: invalid page size");
        uint256 total = allOrderIds.length;
        uint256 count = total < limit ? total : limit;
        ids = new uint256[](count);
        orderPage = new Order[](count);
        for (uint256 index; index < count; ++index) {
            uint256 orderId = allOrderIds[total - index - 1];
            ids[index] = orderId;
            orderPage[index] = orders[orderId];
        }
    }

    function createOrder(
        address tokenIn,
        address tokenOut,
        uint256 amountIn,
        uint256 minAmountOut,
        uint64 expiresAt
    ) external payable nonReentrant returns (uint256 orderId) {
        require(tokenIn != tokenOut, "OrbitOrderBook: identical tokens");
        require(tokenIn == address(0) || tokenOut == address(0), "OrbitOrderBook: ETH pair required");
        require(amountIn > 0 && minAmountOut > 0, "OrbitOrderBook: zero amount");
        require(
            expiresAt > block.timestamp && expiresAt <= block.timestamp + MAX_ORDER_DURATION,
            "OrbitOrderBook: invalid expiry"
        );

        if (tokenIn == address(0)) {
            require(msg.value == amountIn, "OrbitOrderBook: incorrect ETH value");
        } else {
            require(msg.value == 0, "OrbitOrderBook: unexpected ETH");
            IERC20(tokenIn).safeTransferFrom(msg.sender, address(this), amountIn);
        }

        orderId = nextOrderId++;
        orders[orderId] = Order({
            owner: msg.sender,
            tokenIn: tokenIn,
            tokenOut: tokenOut,
            amountIn: amountIn,
            minAmountOut: minAmountOut,
            expiresAt: expiresAt,
            status: Status.Open
        });
        allOrderIds.push(orderId);
        emit OrderCreated(orderId, msg.sender, tokenIn, tokenOut, amountIn, minAmountOut, expiresAt);
    }

    function executeOrder(uint256 orderId) external nonReentrant returns (uint256 amountOut) {
        Order storage order = orders[orderId];
        require(order.status == Status.Open, "OrbitOrderBook: order not open");
        require(block.timestamp < order.expiresAt, "OrbitOrderBook: order expired");

        (uint256 quotedAmountOut, ) = dex.quote(order.tokenIn, order.tokenOut, order.amountIn);
        require(quotedAmountOut >= order.minAmountOut, "OrbitOrderBook: target not reached");

        order.status = Status.Filled;
        if (order.tokenIn != address(0)) {
            IERC20(order.tokenIn).forceApprove(address(dex), order.amountIn);
        }

        amountOut = dex.swapExactInput{value: order.tokenIn == address(0) ? order.amountIn : 0}(
            order.tokenIn,
            order.tokenOut,
            order.amountIn,
            order.minAmountOut,
            order.expiresAt
        );

        if (order.tokenIn != address(0)) {
            IERC20(order.tokenIn).forceApprove(address(dex), 0);
        }
        require(amountOut >= order.minAmountOut, "OrbitOrderBook: minimum output not met");
        _sendAsset(order.tokenOut, order.owner, amountOut);
        emit OrderExecuted(orderId, msg.sender, amountOut);
    }

    function cancelOrder(uint256 orderId) external nonReentrant {
        Order storage order = orders[orderId];
        require(order.owner == msg.sender, "OrbitOrderBook: not order owner");
        require(order.status == Status.Open, "OrbitOrderBook: order not open");

        order.status = Status.Cancelled;
        _sendAsset(order.tokenIn, order.owner, order.amountIn);
        emit OrderCancelled(orderId, order.owner);
    }

    function _sendAsset(address token, address to, uint256 amount) private {
        if (token == address(0)) {
            (bool success, ) = payable(to).call{value: amount}("");
            require(success, "OrbitOrderBook: ETH transfer failed");
        } else {
            IERC20(token).safeTransfer(to, amount);
        }
    }
}
