// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

contract OrbitDEX is ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 public constant FEE_BPS = 30;
    uint256 public constant BPS_DENOMINATOR = 10_000;

    struct Pool {
        address token0;
        address token1;
        uint256 reserve0;
        uint256 reserve1;
        uint256 totalLiquidity;
        bool exists;
    }

    mapping(bytes32 => Pool) private pools;
    mapping(bytes32 => mapping(address => uint256)) public liquidityOf;
    bytes32[] private poolIds;

    event PoolCreated(address indexed token0, address indexed token1, bytes32 indexed poolId);
    event LiquidityAdded(
        address indexed provider,
        address indexed token0,
        address indexed token1,
        uint256 amount0,
        uint256 amount1,
        uint256 liquidity
    );
    event LiquidityRemoved(
        address indexed provider,
        address indexed token0,
        address indexed token1,
        uint256 amount0,
        uint256 amount1,
        uint256 liquidity
    );
    event Swap(
        address indexed trader,
        address indexed tokenIn,
        address indexed tokenOut,
        uint256 amountIn,
        uint256 amountOut
    );

    function getPoolId(address tokenA, address tokenB) public pure returns (bytes32) {
        require(tokenA != address(0) || tokenB != address(0), "OrbitDEX: invalid pair");
        require(tokenA != tokenB, "OrbitDEX: identical tokens");
        (address token0, address token1) = _sortTokens(tokenA, tokenB);
        return keccak256(abi.encodePacked(token0, token1));
    }

    function createPool(address tokenA, address tokenB) external returns (bytes32 poolId) {
        poolId = getPoolId(tokenA, tokenB);
        require(!pools[poolId].exists, "OrbitDEX: pool exists");
        (address token0, address token1) = _sortTokens(tokenA, tokenB);
        pools[poolId] = Pool(token0, token1, 0, 0, 0, true);
        poolIds.push(poolId);
        emit PoolCreated(token0, token1, poolId);
    }

    function poolCount() external view returns (uint256) {
        return poolIds.length;
    }

    function getPoolAt(uint256 index) external view returns (
        bytes32 poolId,
        address token0,
        address token1,
        uint256 reserve0,
        uint256 reserve1,
        uint256 totalLiquidity
    ) {
        poolId = poolIds[index];
        Pool storage pool = pools[poolId];
        return (poolId, pool.token0, pool.token1, pool.reserve0, pool.reserve1, pool.totalLiquidity);
    }

    function getReserves(address tokenA, address tokenB) external view returns (
        uint256 reserveA,
        uint256 reserveB,
        uint256 totalLiquidity
    ) {
        bytes32 poolId = getPoolId(tokenA, tokenB);
        Pool storage pool = pools[poolId];
        require(pool.exists, "OrbitDEX: pool not found");
        (reserveA, reserveB) = tokenA == pool.token0
            ? (pool.reserve0, pool.reserve1)
            : (pool.reserve1, pool.reserve0);
        totalLiquidity = pool.totalLiquidity;
    }

    function addLiquidity(
        address tokenA,
        address tokenB,
        uint256 amountA,
        uint256 amountB,
        uint256 minLiquidity,
        uint256 deadline
    ) external payable nonReentrant returns (uint256 liquidity) {
        require(block.timestamp <= deadline, "OrbitDEX: expired");
        require(amountA > 0 && amountB > 0, "OrbitDEX: zero amount");
        bytes32 poolId = getPoolId(tokenA, tokenB);
        Pool storage pool = pools[poolId];
        require(pool.exists, "OrbitDEX: pool not found");

        (uint256 amount0, uint256 amount1) = tokenA == pool.token0
            ? (amountA, amountB)
            : (amountB, amountA);
        _collectAssets(pool.token0, pool.token1, amount0, amount1);

        if (pool.totalLiquidity == 0) {
            liquidity = _sqrt(amount0 * amount1);
        } else {
            uint256 liquidity0 = amount0 * pool.totalLiquidity / pool.reserve0;
            uint256 liquidity1 = amount1 * pool.totalLiquidity / pool.reserve1;
            liquidity = liquidity0 < liquidity1 ? liquidity0 : liquidity1;
        }
        require(liquidity > 0 && liquidity >= minLiquidity, "OrbitDEX: insufficient LP output");

        pool.reserve0 += amount0;
        pool.reserve1 += amount1;
        pool.totalLiquidity += liquidity;
        liquidityOf[poolId][msg.sender] += liquidity;
        emit LiquidityAdded(msg.sender, pool.token0, pool.token1, amount0, amount1, liquidity);
    }

    function removeLiquidity(
        address tokenA,
        address tokenB,
        uint256 liquidity,
        uint256 minAmountA,
        uint256 minAmountB,
        uint256 deadline
    ) external nonReentrant returns (uint256 amountA, uint256 amountB) {
        require(block.timestamp <= deadline, "OrbitDEX: expired");
        require(liquidity > 0, "OrbitDEX: zero liquidity");
        bytes32 poolId = getPoolId(tokenA, tokenB);
        Pool storage pool = pools[poolId];
        require(pool.exists, "OrbitDEX: pool not found");
        uint256 ownedLiquidity = liquidityOf[poolId][msg.sender];
        require(ownedLiquidity >= liquidity, "OrbitDEX: insufficient LP shares");

        uint256 amount0 = liquidity * pool.reserve0 / pool.totalLiquidity;
        uint256 amount1 = liquidity * pool.reserve1 / pool.totalLiquidity;
        (amountA, amountB) = tokenA == pool.token0 ? (amount0, amount1) : (amount1, amount0);
        require(amountA >= minAmountA && amountB >= minAmountB, "OrbitDEX: slippage exceeded");
        require(amount0 > 0 && amount1 > 0, "OrbitDEX: zero withdrawal");

        liquidityOf[poolId][msg.sender] = ownedLiquidity - liquidity;
        pool.totalLiquidity -= liquidity;
        pool.reserve0 -= amount0;
        pool.reserve1 -= amount1;
        _sendAsset(pool.token0, msg.sender, amount0);
        _sendAsset(pool.token1, msg.sender, amount1);
        emit LiquidityRemoved(msg.sender, pool.token0, pool.token1, amount0, amount1, liquidity);
    }

    function swapExactInput(
        address tokenIn,
        address tokenOut,
        uint256 amountIn,
        uint256 minAmountOut,
        uint256 deadline
    ) external payable nonReentrant returns (uint256 amountOut) {
        require(block.timestamp <= deadline, "OrbitDEX: expired");
        require(amountIn > 0, "OrbitDEX: zero input");
        bytes32 poolId = getPoolId(tokenIn, tokenOut);
        Pool storage pool = pools[poolId];
        require(pool.exists, "OrbitDEX: pool not found");

        bool zeroForOne = tokenIn == pool.token0;
        uint256 reserveIn = zeroForOne ? pool.reserve0 : pool.reserve1;
        uint256 reserveOut = zeroForOne ? pool.reserve1 : pool.reserve0;
        amountOut = getAmountOut(amountIn, reserveIn, reserveOut);
        require(amountOut > 0, "OrbitDEX: zero output");
        require(amountOut >= minAmountOut, "OrbitDEX: slippage exceeded");
        require(amountOut < reserveOut, "OrbitDEX: insufficient liquidity");

        _collectInput(tokenIn, amountIn);
        if (zeroForOne) {
            pool.reserve0 += amountIn;
            pool.reserve1 -= amountOut;
        } else {
            pool.reserve1 += amountIn;
            pool.reserve0 -= amountOut;
        }
        _sendAsset(tokenOut, msg.sender, amountOut);
        emit Swap(msg.sender, tokenIn, tokenOut, amountIn, amountOut);
    }

    function getAmountOut(
        uint256 amountIn,
        uint256 reserveIn,
        uint256 reserveOut
    ) public pure returns (uint256 amountOut) {
        require(amountIn > 0, "OrbitDEX: zero input");
        require(reserveIn > 0 && reserveOut > 0, "OrbitDEX: insufficient liquidity");
        uint256 amountInWithFee = amountIn * (BPS_DENOMINATOR - FEE_BPS);
        amountOut = amountInWithFee * reserveOut /
            (reserveIn * BPS_DENOMINATOR + amountInWithFee);
    }

    function quote(
        address tokenIn,
        address tokenOut,
        uint256 amountIn
    ) external view returns (uint256 amountOut, uint256 priceImpactBps) {
        bytes32 poolId = getPoolId(tokenIn, tokenOut);
        Pool storage pool = pools[poolId];
        require(pool.exists, "OrbitDEX: pool not found");
        bool zeroForOne = tokenIn == pool.token0;
        uint256 reserveIn = zeroForOne ? pool.reserve0 : pool.reserve1;
        uint256 reserveOut = zeroForOne ? pool.reserve1 : pool.reserve0;
        amountOut = getAmountOut(amountIn, reserveIn, reserveOut);
        uint256 spotOutput = amountIn * reserveOut / reserveIn;
        priceImpactBps = spotOutput == 0 ? 0 : (spotOutput - amountOut) * BPS_DENOMINATOR / spotOutput;
    }

    function _collectAssets(address token0, address token1, uint256 amount0, uint256 amount1) private {
        uint256 ethAmount = token0 == address(0) ? amount0 : token1 == address(0) ? amount1 : 0;
        require(msg.value == ethAmount, "OrbitDEX: incorrect ETH value");
        if (token0 != address(0)) _transferInExact(token0, amount0);
        if (token1 != address(0)) _transferInExact(token1, amount1);
    }

    function _collectInput(address tokenIn, uint256 amountIn) private {
        if (tokenIn == address(0)) {
            require(msg.value == amountIn, "OrbitDEX: incorrect ETH value");
        } else {
            require(msg.value == 0, "OrbitDEX: unexpected ETH");
            _transferInExact(tokenIn, amountIn);
        }
    }

    function _transferInExact(address token, uint256 amount) private {
        IERC20 asset = IERC20(token);
        uint256 balanceBefore = asset.balanceOf(address(this));
        asset.safeTransferFrom(msg.sender, address(this), amount);
        require(asset.balanceOf(address(this)) - balanceBefore == amount, "OrbitDEX: unsupported token transfer");
    }

    function _sendAsset(address token, address to, uint256 amount) private {
        if (token == address(0)) {
            (bool success, ) = payable(to).call{value: amount}("");
            require(success, "OrbitDEX: ETH transfer failed");
        } else {
            IERC20(token).safeTransfer(to, amount);
        }
    }

    function _sortTokens(address tokenA, address tokenB) private pure returns (address token0, address token1) {
        require(tokenA != tokenB, "OrbitDEX: identical tokens");
        (token0, token1) = tokenA < tokenB ? (tokenA, tokenB) : (tokenB, tokenA);
    }

    function _sqrt(uint256 value) private pure returns (uint256 result) {
        if (value == 0) return 0;
        result = value;
        uint256 next = (value / 2) + 1;
        while (next < result) {
            result = next;
            next = (value / next + next) / 2;
        }
    }
}
